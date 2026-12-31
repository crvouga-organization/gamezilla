import {
  resultKey,
  resultScope,
  sanitized,
  sourceAttempt,
} from './failure-workflow-history';
import { type Job, origin, type Run } from './workflow-evidence';

type Result = { job: string; reason: string; pass: boolean; key: string };

function plain(value: string) {
  return sanitized(value)
    .replace(/[^\p{L}\p{N} ._:,()/-]/gu, ' ')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, 240);
}

function evidence(run: Run) {
  const link =
    /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/(?:runs\/\d+|workflows\/[\w.-]+\.ya?ml)$/.test(
      run.html_url
    );
  const label =
    run.event === 'schedule-watch'
      ? 'Schedule history'
      : 'Run ' + run.id + ', attempt ' + run.run_attempt;
  return (
    (link ? '[' + label + '](' + run.html_url + ')' : label) +
    ' · commit `' +
    plain(run.head_sha) +
    '`'
  );
}

function issueReport(run: Run, { job, reason, key }: Result) {
  const file = run.path.split('/').at(-1) ?? run.path;
  const title = ('[CI] ' + plain(file) + ' · ' + plain(job)).slice(0, 220);
  const seed = /^(?:fuzz|pbt-random) replay_seed (-?\d+) /.exec(job)?.[1];
  const scope = /^([A-Za-z ]+) \/ Run the task graph$/.exec(job)?.[1];
  const body = [
    '`' + plain(job) + '` · ' + plain(reason),
    evidence(run),
    origin(run)
      ? 'Source run ' + origin(run)?.[1] + ' attempt ' + sourceAttempt(run)
      : '',
    seed && file === 'verify-randomized-tests.yml'
      ? '`gh workflow run verify-randomized-tests.yml --ref main -f replay_seed=' +
        seed +
        '`'
      : '',
    scope && file === 'verify-source.yml'
      ? '`./mise-tasks/verify-source "' + scope + '"`'
      : '',
    '<!-- ci-result:' + key + ' ' + run.id + ' ' + run.run_attempt + ' -->',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { title, body };
}

export type Issue = { number: number; body: string | null; state?: string };
export const metadata = /<!-- ci-result:(\S+) (\d+) (\d+) -->/;
export const red = (result: string) =>
  !['success', 'neutral', 'skipped'].includes(result);
export const scope = (run: Run) => resultScope(run.path, run.event);
export type Change = {
  run: Run;
  key: string;
  number?: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
};

export const sourceOrder = /^Source run (\d+) attempt (\d+)$/m;

function olderSource(run: Run, prior: Issue | undefined) {
  const source = origin(run);
  const previous = prior?.body?.match(sourceOrder);
  if (!source || !previous) return false;
  return previous[1] === source[1]
    ? Number(previous[2]) > sourceAttempt(run)
    : Number(previous[1]) > Number(source[1]);
}

function alreadyReported(run: Run, prior: Issue | undefined, pass: boolean) {
  const marker = prior?.body?.match(metadata);
  if (!marker) return false;
  if (olderSource(run, prior)) return true;
  if (Number(marker[2]) !== run.id) return Number(marker[2]) > run.id;
  if (Number(marker[3]) !== run.run_attempt)
    return Number(marker[3]) > run.run_attempt;
  return !(pass && run.event.startsWith('completion-'));
}

function addResult(
  changes: Map<string, Change>,
  run: Run,
  known: ReadonlyMap<string, Issue>,
  { job, pass, reason }: { job: string; pass: boolean; reason: string }
) {
  const key = resultKey(run.path, run.event, job);
  const prior = known.get(key);
  if (alreadyReported(run, prior, pass)) return;
  if (pass && (!prior || prior.state === 'closed' || changes.has(key))) return;
  const { title, body } = issueReport(run, { job, pass, reason, key });
  changes.set(key, {
    run,
    key,
    ...(prior && prior.state !== 'closed' ? { number: prior.number } : {}),
    title,
    body,
    state: pass ? 'closed' : 'open',
  });
}

export function scheduledSkip(run: Run) {
  return (
    run.conclusion === 'skipped' &&
    (run.event === 'schedule' ||
      (run.event === 'push' &&
        run.path.startsWith('.github/workflows/verify-')))
  );
}
export function reconcile(
  run: Run,
  jobs: readonly Job[],
  known: ReadonlyMap<string, Issue>
): Change[] {
  const changes = new Map<string, Change>();
  if (!observedSmoke(run, jobs)) return [];
  const record = (job: string, pass: boolean, reason: string) =>
    addResult(changes, run, known, { job, pass, reason });
  if (scheduledSkip(run))
    record('workflow execution', false, 'expected execution skipped');
  const attempted = jobs.filter(
    (j) => j.conclusion !== 'cancelled' || j.steps?.length
  );
  recordJobs(run, attempted, record);
  if (run.event === 'push' && run.conclusion === 'success')
    recoveredSchedules(run, jobs, known, changes);
  retiredShards(run, jobs, known, record);
  if (red(run.conclusion) && !attempted.some((j) => red(j.conclusion)))
    record('workflow execution', false, run.conclusion);
  if (
    run.conclusion === 'success' &&
    jobs.some((j) => j.conclusion === 'success')
  )
    record('workflow execution', true, 'passed');
  recordOpeningCase(run, jobs, changes);
  return [...changes.values()];
}

type RecordResult = (job: string, pass: boolean, reason: string) => void;
function recordSteps(job: Job, record: RecordResult) {
  let failed = false;
  for (const step of job.steps ?? []) {
    const key = job.name + ' / ' + step.name;
    if (step.conclusion && red(step.conclusion)) {
      failed = true;
      record(key, false, step.conclusion + ' during ' + step.name);
    } else if (step.conclusion === 'success' && job.conclusion === 'success') {
      record(key, true, 'passed');
    }
  }
  return failed;
}

function recordJobs(run: Run, attempted: readonly Job[], record: RecordResult) {
  for (const job of attempted) {
    const attributed =
      job !== smokeResult(run, attempted) && recordSteps(job, record);
    if (job.conclusion === 'success') record(job.name, true, 'passed');
    else if (
      job.conclusion === 'skipped' &&
      run.event === 'push' &&
      run.path.startsWith('.github/workflows/verify-')
    )
      record(job.name, false, 'verification job skipped');
    else if (!attributed && red(job.conclusion))
      record(job.name, false, job.conclusion);
  }
}
function recoveredSchedules(
  run: Run,
  jobs: readonly Job[],
  known: ReadonlyMap<string, Issue>,
  changes: Map<string, Change>
) {
  const source = [
    ['Game Tests', 'game-tests'],
    ['Contracts', 'contracts'],
    ['Fast unit tests', 'fast-unit-tests'],
    ['Worker bundle', 'worker-bundle'],
    ['Typecheck', 'typecheck'],
    ['Typecheck', 'typecheck-cache'],
    ['Architecture', 'architecture'],
    ['Workflow security', 'workflow-security'],
    ['Specifications', 'specifications'],
    ['Lint', 'lint'],
    ['Generated', 'generated-files'],
  ] as const;
  const checks = run.path.endsWith('/verify-source.yml')
    ? source
    : ([
        ['Schema', 'schema-evolution'],
        ['Secrets', 'secret-scanning'],
      ] as const);
  for (const [job, name] of checks) {
    const path = '.github/workflows/verify-' + name + '.yml';
    if (checks !== source && path !== run.path) continue;
    if (!jobs.some((j) => j.name === job && j.conclusion === 'success'))
      continue;
    addResult(changes, { ...run, path, event: 'schedule-watch' }, known, {
      job: 'schedule',
      pass: true,
      reason: 'replacement passed',
    });
  }
}
function smokeResult(run: Run, jobs: readonly Job[]) {
  return run.path.endsWith('/verify-production-smoke.yml') &&
    run.event === 'workflow_run'
    ? jobs.find((job) => job.name === 'Production smoke')
    : undefined;
}
function observedSmoke(run: Run, jobs: readonly Job[]) {
  const smoke = smokeResult(run, jobs);
  if (
    smoke &&
    run.conclusion === 'success' &&
    !smoke.steps?.some(
      (step) =>
        step.name === 'Live opening matches the deployment' &&
        step.conclusion === 'success'
    )
  )
    return false;
  return true;
}
function recordOpeningCase(
  run: Run,
  jobs: readonly Job[],
  changes: Map<string, Change>
) {
  const smoke = smokeResult(run, jobs);
  if (smoke?.conclusion === 'failure') {
    const parts = ['compact', 'wide', 'module'].filter((part) =>
      smoke.steps?.some(
        (step) =>
          step.name === 'Missing opening part ' + part &&
          step.conclusion === 'success'
      )
    );
    if (parts.length) {
      const change = changes.get(resultKey(run.path, run.event, smoke.name));
      if (change)
        change.body += '\n\nOpening regression v1: ' + parts.join(',');
    }
  }
}

function retiredShards(
  run: Run,
  jobs: readonly Job[],
  known: ReadonlyMap<string, Issue>,
  record: (job: string, pass: boolean, reason: string) => void
) {
  for (const key of known.keys()) {
    const prefix = scope(run) + '.';
    if (!key.startsWith(prefix)) continue;
    const name = decodeURIComponent(key.slice(prefix.length));
    const family = name.replace(/ \(\d+\/\d+\)$/, '');
    if (family === name || jobs.some((j) => j.name === name)) continue;
    const siblings = jobs.filter(
      (j) => j.name.replace(/ \(\d+\/\d+\)$/, '') === family
    );
    if (allShardsPassed(siblings))
      record(name, true, 'all replacement shards passed');
  }
}

function allShardsPassed(siblings: Job[]) {
  if (!siblings.length || siblings.some((j) => j.conclusion !== 'success'))
    return false;
  const names = new Set(siblings.map((j) => j.name));
  return siblings.every(({ name }) => {
    const match = name.match(/ \((\d+)\/(\d+)\)$/);
    return (
      match &&
      Number(match[2]) === names.size &&
      Number(match[1]) >= 1 &&
      Number(match[1]) <= names.size
    );
  });
}
