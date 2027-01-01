// @io-wall-ok environment network
import {
  arrayOf,
  checked,
  type Guard,
  isObjectValue,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from './checked-shape';
import {
  type Change,
  type Issue,
  independentFailure,
  metadata,
  reconcile,
  red,
  scheduledSkip,
  scope,
  unchangedFailure,
  updatedEvidence,
} from './failure-reconciliation-report';
import {
  currentIssueKey,
  currentRun,
  definition,
  sourceAttempt,
  sourceJob,
  workflowFiles,
} from './failure-workflow-history';
import { isJsonRecord, jsonRecordField } from './json-fields';
import { nullable } from './json-narrow';
import { randomizedEvidence } from './randomized-evidence';
import { scriptClock } from './script-clock';
import {
  observationOverlapMs,
  skipDisplacedRun,
} from './verification-replacement';
import {
  grace,
  jobShape,
  missingObservers,
  observedRun,
  observers,
  origin,
  type Run,
  runShape,
  stalled,
} from './workflow-evidence';
import {
  equivalentDispatch,
  scheduleDue,
  scheduleObserved,
  workflowCreatedMap,
  workflowsShape,
} from './workflow-schedule';

export { due } from './workflow-schedule';
export { reconcile };

const issueShape = objectOf({
  number: isSafeInteger,
  body: nullable(isString),
  state: isString,
  user: objectOf({ login: isString }),
  pull_request: optional(isObjectValue),
});
async function api<T>(
  path: string,
  guard: Guard<T>,
  body?: object
): Promise<T> {
  const response = await fetch(
    'https://api.github.com/repos/' +
      process.env['GITHUB_REPOSITORY'] +
      '/' +
      path,
    {
      signal: scriptClock.timeout(30000),
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + process.env['GH_TOKEN'],
        'Content-Type': 'application/json',
      },
      ...(body
        ? {
            method: path === 'issues' ? 'POST' : 'PATCH',
            body: JSON.stringify(body),
          }
        : {}),
    }
  );
  if (!response.ok)
    throw new Error('GitHub ' + path + ' returned ' + response.status);
  return checked(guard, await response.json(), path);
}

async function pages<T>(
  path: string,
  guard: Guard<T>,
  items: (value: T) => readonly unknown[]
) {
  const result: T[] = [];
  const sep = path.includes('?') ? '&' : '?';
  for (let page = 1; page <= 100; page++) {
    const value = await api(path + sep + 'per_page=100&page=' + page, guard);
    result.push(value);
    if (items(value).length < 100) return result;
  }
  throw new Error('Pagination limit exceeded for ' + path);
}

const overlap = 9 * 3600000;

async function freshIssue(prior: Issue) {
  const path = 'issues/' + prior.number;
  const current = await api(path, issueShape);
  if (
    current.state !== 'open' ||
    current.body?.match(metadata)?.[0] !== prior.body?.match(metadata)?.[0]
  )
    throw new Error('Issue changed during reporting');
  return current;
}

async function persist(change: Change, prior?: Issue) {
  const { title, body, state } = change;
  if (!prior || prior.state === 'closed')
    return api('issues', issueShape, { title, body, labels: ['ci-failure'] });
  const old = prior.body ?? '';
  const opening = body.match(/^Opening regression v1: .+$/m)?.[0];
  const extra = opening && !old.includes(opening) ? '\n\n' + opening : '';

  if (!extra && unchangedFailure(change, old)) return;
  const current = await freshIssue(prior);
  return api('issues/' + prior.number, issueShape, {
    ...(state === 'closed' ? { state } : {}),
    body: updatedEvidence(current.body ?? '', change) + extra,
  });
}

export async function sweep() {
  const now = scriptClock.now();
  if (!process.env['GITHUB_REPOSITORY'] || !process.env['GH_TOKEN'])
    throw new Error('Repository and token required');
  const previous = await api(
    'actions/workflows/ops-failure-reconciliation.yml/runs?branch=main&status=success&per_page=1',
    objectOf({ workflow_runs: arrayOf(objectOf({ created_at: isString })) })
  );
  const checkpoint = previous.workflow_runs[0]?.created_at;
  const from = checkpoint ? Date.parse(checkpoint) : now - 3600000;
  const known = await readIssues(from);
  const comparisons = new Map<string, boolean>();
  async function apply(changes: Change[]) {
    for (const change of changes) {
      const prior = known.get(change.key);
      if (!(await applicable(change, prior, comparisons))) continue;
      const result = await persist(change, prior);
      if (result) known.set(change.key, result);
    }
  }
  const runs = await results(from, now, known, apply);
  await schedules({ from, now }, apply, known, runs);
}

async function readIssues(from: number) {
  const known = new Map<string, Issue>();
  const filters = [
    'state=open',
    'state=closed&since=' + new Date(from - overlap).toISOString(),
  ];
  for (const filter of filters) {
    for (const issue of (
      await pages(
        'issues?labels=ci-failure&' + filter,
        arrayOf(issueShape),
        (v) => v
      )
    ).flat()) {
      if (issue.pull_request) continue;
      const key = currentIssueKey(issue.body?.match(metadata)?.[1]);
      if (key && issue.user.login === 'github-actions[bot]' && !known.has(key))
        known.set(key, issue);
    }
  }
  return known;
}

function expectedJobs(run: Run) {
  if (run.event !== 'push' || !run.path.startsWith('.github/workflows/verify-'))
    return 0;
  const jobs = Object.values(
    jsonRecordField(definition(run.path), 'jobs') ?? {}
  );
  const only = jobs[0];
  if (jobs.length !== 1 || !isJsonRecord(only)) return Math.max(1, jobs.length);
  const strategy = jsonRecordField(only, 'strategy');
  const axes = Object.values(jsonRecordField(strategy, 'matrix') ?? {});
  if (axes.length === 1 && Array.isArray(axes[0])) return axes[0].length;
  return ['strategy', 'if', 'needs', 'continue-on-error'].some((k) => k in only)
    ? 1
    : 0;
}

function observable(original: Run, from: number, known: Map<string, Issue>) {
  const run = observedRun(original);
  if (Date.parse(run.updated_at) < from - observationOverlapMs)
    return undefined;
  if (!run.conclusion || run.conclusion === 'neutral') return undefined;
  if (
    !expectedJobs(run) &&
    !red(run.conclusion) &&
    !scheduledSkip(run) &&
    ![...known].some(
      ([k, i]) => i.state !== 'closed' && k.startsWith(scope(run) + '.')
    )
  )
    return undefined;
  return run;
}
function localRun(run: Run) {
  return (
    run.head_repository !== null &&
    (!run.head_repository ||
      run.head_repository.full_name === process.env['GITHUB_REPOSITORY'])
  );
}

function completion(run: Run, from: number, now: number) {
  if (!run.conclusion)
    return stalled(run, definition(run.path), now) ? 'stalled' : undefined;
  return run.conclusion === 'success' &&
    Date.parse(run.updated_at) >= from - observationOverlapMs
    ? 'success'
    : undefined;
}

async function freshness(
  runs: Run[],
  { from, now }: { from: number; now: number },
  known: Map<string, Issue>,
  apply: (c: Change[]) => Promise<void>
) {
  for (const r of missingObservers(runs, observers(), from, now))
    await apply(
      reconcile(
        r,
        [
          {
            name: sourceJob(String(r.id), r.run_attempt),
            conclusion: r.conclusion,
          },
        ],
        known
      )
    );
  for (const run of runs) {
    const id = origin(run)?.[1];
    if (id && run.conclusion === 'success')
      await apply(
        reconcile(
          {
            ...observedRun(run),
            event: 'missing-observer',
            conclusion: 'success',
          },
          [{ name: sourceJob(id, sourceAttempt(run)), conclusion: 'success' }],
          known
        )
      );
    const status = completion(run, from, now);
    if (!status) continue;
    await apply(
      reconcile(
        { ...run, event: 'completion-' + run.event, conclusion: 'success' },
        [{ name: 'completion', conclusion: status }],
        known
      )
    );
  }
}
function laterFailure(other: Run, run: Run) {
  return (
    other.path === run.path &&
    other.id > run.id &&
    !!other.conclusion &&
    (red(other.conclusion) ||
      scheduledSkip(other) ||
      expectedJobs(other) > 0) &&
    Date.parse(other.updated_at) <= Date.parse(run.updated_at)
  );
}

async function results(
  from: number,
  now: number,
  known: Map<string, Issue>,
  apply: (changes: Change[]) => Promise<void>
) {
  const runs = (await recent(from, now)).filter(localRun);
  await freshness(runs, { from, now }, known, apply);
  const evidence = new Map<number, ReturnType<typeof randomizedEvidence>>();
  async function jobs(run: Run) {
    const cached = evidence.get(run.id);
    if (cached) return cached;
    const raw = (
      await pages(
        `actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?filter=latest`,
        objectOf({ jobs: arrayOf(jobShape) }),
        (v) => v.jobs
      )
    ).flatMap((v) => v.jobs);
    const result = randomizedEvidence(run, raw);
    if (
      run.conclusion === 'success' &&
      new Set(raw.map((j) => j.name)).size < expectedJobs(run)
    )
      result.push({
        name: 'workflow execution',
        conclusion: 'incomplete job coverage',
      });
    evidence.set(run.id, result);
    return result;
  }
  async function supersedingFailures(run: Run) {
    const stale = new Set<string>();
    for (const newer of runs.filter((r) => laterFailure(r, run))) {
      const attempted = await jobs(newer);
      if (skipDisplacedRun(newer, attempted, runs, now)) continue;
      const failures = reconcile(observedRun(newer), attempted, new Map());
      for (const failure of failures) stale.add(failure.key);
    }
    return stale;
  }
  for (const original of runs) {
    const run = observable(original, from, known);
    if (!run) continue;
    const attempted = await jobs(run);
    if (skipDisplacedRun(run, attempted, runs, now)) continue;
    const changes = reconcile(run, attempted, known);
    const stale = changes.some((c) => c.state === 'closed')
      ? await supersedingFailures(run)
      : new Set<string>();
    await apply(changes.filter((c) => c.state === 'open' || !stale.has(c.key)));
  }
  return runs;
}

function revision(body: string | null | undefined) {
  return (
    body?.match(metadata)?.[4] ?? body?.match(/commit `([a-f0-9]{40})`/)?.[1]
  );
}

async function applicable(
  change: Change,
  previous: Issue | undefined,
  comparisons: Map<string, boolean>
) {
  const { run } = change;
  if (independentFailure(change, previous)) return true;
  const prior = revision(previous?.body);
  if (prior === '-') return false;
  if (!prior) return change.state === 'open';
  if (!/^[a-f0-9]{40}$/.test(run.head_sha)) return false;
  if (prior === run.head_sha) return true;
  if (run.event === 'missing-observer') return false;
  const path = 'compare/' + prior + '...' + run.head_sha + '?per_page=1';
  const cached = comparisons.get(path);
  if (cached !== undefined) return cached;
  const comparison = await api(path, objectOf({ status: isString }));
  const ahead = comparison.status === 'ahead';
  comparisons.set(path, ahead);
  return ahead;
}

async function recent(from: number, now: number) {
  const runs = new Map<number, Run>();
  const pending = [{ start: from - overlap, end: now }];
  async function scan(start: number, end: number): Promise<void> {
    const path =
      'actions/runs?branch=main&created=' +
      new Date(start).toISOString().slice(0, 19) +
      'Z..' +
      new Date(end).toISOString().slice(0, 19) +
      'Z';
    const shape = objectOf({
      total_count: isSafeInteger,
      workflow_runs: arrayOf(runShape),
    });
    for (let page = 1; page <= 10; page++) {
      const data = await api(path + '&per_page=100&page=' + page, shape);
      if (data.total_count >= 1000 && end - start > 2000) {
        const middle = Math.floor((start + end) / 2);
        pending.push({ start: middle, end }, { start, end: middle });
        return;
      }
      for (const run of data.workflow_runs)
        runs.set(
          run.id,
          currentRun({ ...run, conclusion: run.conclusion ?? '' })
        );
      if (data.workflow_runs.length < 100 || page * 100 >= data.total_count)
        return;
    }
    throw new Error('Actions result window exceeded');
  }
  for (let i = 0; i < 1000; i++) {
    const window = pending.pop();
    if (!window) break;
    await scan(window.start, window.end);
  }
  if (pending.length) throw new Error('Actions scan limit exceeded');
  return [...runs.values()].sort((a, b) => a.id - b.id);
}

function scheduleRun(dir: string, file: string, now: number): Run {
  return {
    path: dir + file,
    event: 'schedule-watch',
    id: Number(process.env['GITHUB_RUN_ID']),
    run_attempt: Number(process.env['GITHUB_RUN_ATTEMPT']),
    head_sha: process.env['GITHUB_SHA'] ?? '',
    created_at: new Date(now).toISOString(),
    updated_at: new Date(now).toISOString(),
    html_url:
      'https://github.com/' +
      process.env['GITHUB_REPOSITORY'] +
      '/actions/workflows/' +
      file,
    conclusion: 'success',
  };
}
async function latestSchedule(file: string, runs: Run[]) {
  const recent = runs.findLast(
    (item) =>
      item.path === '.github/workflows/' + file && scheduleObserved(item)
  );
  if (recent) return Date.parse(recent.created_at);
  const scheduled = await lastTrigger(file, 'schedule');
  if (!equivalentDispatch('.github/workflows/' + file)) return scheduled;
  return Math.max(
    scheduled,
    await lastTrigger(file, 'workflow_dispatch&status=success')
  );
}

async function lastTrigger(file: string, filter: string) {
  const history = await api(
    'actions/workflows/' +
      file +
      '/runs?branch=main&event=' +
      filter +
      '&per_page=1',
    objectOf({ workflow_runs: arrayOf(objectOf({ created_at: isString })) })
  );
  const last = history.workflow_runs[0]?.created_at;
  return last ? Date.parse(last) : 0;
}
async function readWorkflow(
  run: Run,
  known: Map<string, Issue>,
  apply: (changes: Change[]) => Promise<void>
) {
  const config = definition(run.path);
  if (!config) {
    await apply(
      reconcile(
        run,
        [{ name: 'definition', conclusion: 'invalid YAML' }],
        known
      )
    );
    return undefined;
  }
  if (known.has(scope(run) + '.definition'))
    await apply(
      reconcile(run, [{ name: 'definition', conclusion: 'success' }], known)
    );
  return config;
}
async function schedules(
  { from, now }: { from: number; now: number },
  apply: (changes: Change[]) => Promise<void>,
  known: Map<string, Issue>,
  runs: Run[]
) {
  const dir = '.github/workflows/';
  const created = workflowCreatedMap(
    await pages('actions/workflows', workflowsShape, (v) => v.workflows)
  );
  const schedule = objectOf({
    on: objectOf({ schedule: arrayOf(objectOf({ cron: isString })) }),
  });
  for (const file of workflowFiles()) {
    const run = scheduleRun(dir, file, now);
    const config = await readWorkflow(run, known, apply);
    if (!schedule(config)) continue;
    const createdAt = created.get(run.path);
    if (createdAt === undefined) continue;
    const open = known.get(scope(run) + '.schedule')?.state === 'open';
    const check = (start: number) =>
      scheduleDue(config.on.schedule, { start, now, createdAt });
    if (!check(from - grace) && !open) continue;
    const overdue = check(await latestSchedule(file, runs));
    if (open && overdue) continue;
    await apply(
      reconcile(
        run,
        [{ name: 'schedule', conclusion: overdue ? 'overdue' : 'success' }],
        known
      )
    );
  }
}
if (import.meta.main) await sweep();
