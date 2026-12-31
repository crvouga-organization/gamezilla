import { impact } from './failure-metrics';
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

function guidance(run: Run, job: string) {
  if (
    run.path.endsWith('/verify-randomized-tests.yml') &&
    job.includes(' replay_seed ')
  )
    return 'Run Verify Randomized Tests on main with the replay_seed shown above. Only a successful replay of this file and seed resolves this issue.';
  if (run.event === 'schedule-watch')
    return 'Check the workflow definition and compare its cron schedule with the latest scheduled run on main.';
  if (run.event === 'missing-observer')
    return 'Compare the source run with the downstream workflow trigger, branch filters and run history.';
  if (run.event.startsWith('completion-'))
    return 'Check pending jobs, runner availability and timeouts in the linked run.';
  if (job === 'workflow execution')
    return 'Inspect the run summary for startup, cancellation or workflow configuration errors.';
  return 'To reproduce, check out the reported commit and use the job’s setup, matrix values and failing step from the linked run. For production writes, inspect the logs and reproduce in isolation.';
}

function issueReport(
  run: Run,
  result: Result,
  prior?: { state?: string; body: string | null }
) {
  const { job, reason, pass, key } = result;
  const text = prior?.state === 'closed' ? '' : (prior?.body ?? '');
  const first =
    text.match(/^First observed ([\dTZ:.+-]+)$/m)?.[1] ?? run.updated_at;
  const count = Number(text.match(/^Occurrences (\d+)$/m)?.[1] ?? 0);
  const file = run.path.split('/').at(-1) ?? run.path;
  const title = ('[CI] ' + plain(file) + ' · ' + plain(job)).slice(0, 220);
  const body = [
    'First observed ' + plain(first),
    'Run started ' + plain(run.created_at),
    'Impact: ' + impact(run),
    origin(run)
      ? 'Source run ' + origin(run)?.[1] + ' attempt ' + sourceAttempt(run)
      : '',
    'Occurrences ' + String(pass ? count : count + 1),
    (pass ? 'Verified recovery' : 'Latest failure') +
      ' ' +
      plain(run.updated_at) +
      ' · `' +
      plain(reason) +
      '`',
    'Workflow `' +
      plain(run.path) +
      '` · event `' +
      plain(run.event) +
      '` · job `' +
      plain(job) +
      '`',
    evidence(run),
    pass ? '' : guidance(run, job),
    '<!-- ci-result:' + key + ' ' + run.id + ' ' + run.run_attempt + ' -->',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { title, body };
}

export function retainOpeningCases(body: string, prior?: string | null) {
  const pattern =
    /^Opening regression v1: (?:compact|wide|module)(?:,(?:compact|wide|module)){0,2}$/gm;
  const cases = new Set([
    ...(prior?.match(pattern) ?? []),
    ...(body.match(pattern) ?? []),
  ]);
  return [body.replace(pattern, '').trimEnd(), ...cases].join('\n\n');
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

export function alreadyReported(
  run: Run,
  prior: Issue | undefined,
  pass: boolean
) {
  const marker = prior?.body?.match(metadata);
  if (!marker) return false;
  const source = origin(run);
  const previous = prior?.body?.match(/^Source run (\d+) attempt (\d+)$/m);
  if (
    source &&
    previous &&
    previous[1] === source[1] &&
    Number(previous[2]) > sourceAttempt(run)
  )
    return true;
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
  const { title, body } = issueReport(run, { job, pass, reason, key }, prior);
  changes.set(key, {
    run,
    key,
    ...(prior ? { number: prior.number } : {}),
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
  replacements(run, jobs, record);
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
function replacements(run: Run, jobs: readonly Job[], record: RecordResult) {
  if (run.path.endsWith('/verify-source.yml')) {
    const passed = new Set(
      jobs.filter((j) => j.conclusion === 'success').map((j) => j.name)
    );
    if (passed.has('Contracts'))
      record('Full Contracts', true, 'all contracts passed');
    if (passed.has('Typecheck'))
      record('monitors:typecheck-cache', true, 'workspace typechecked');
    if (
      ['Fast unit tests', 'Game Tests', 'Other unit tests'].every((name) =>
        passed.has(name)
      )
    )
      record('Full Unit Tests', true, 'all unit test scopes passed');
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
