// @io-wall-ok filesystem environment network
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import {
  arrayOf,
  checked,
  type Guard,
  isSafeInteger,
  isString,
  objectOf,
} from './checked-shape';
import {
  currentIssueKey,
  currentRun,
  resultKey,
  resultScope,
} from './failure-workflow-history';
import { nullable } from './json-narrow';
import { scriptClock } from './script-clock';
import {
  grace,
  type Job,
  jobShape,
  missingObservers,
  observedRun,
  observers,
  origin,
  type Run,
  runShape,
  stalled,
  superseded,
  workflowSource,
} from './workflow-evidence';

type Issue = { number: number; body: string | null; state?: string };
const issueShape = objectOf({
  number: isSafeInteger,
  body: nullable(isString),
  state: isString,
  user: objectOf({ login: isString }),
});
const metadata = /<!-- ci-result:(\S+) (\d+) (\d+) -->/;
const red = (result: string) =>
  !['success', 'neutral', 'skipped'].includes(result);
const scope = (run: Run) => resultScope(run.path, run.event);
type Change = {
  key: string;
  number?: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
};

function historyLines(prior: Issue | undefined, run: Run, pass: boolean) {
  const text = prior?.state === 'closed' ? '' : (prior?.body ?? '');
  const first = text.match(/First observed (\S+)/)?.[1] ?? run.updated_at;
  const count = Number(text.match(/Occurrences (\d+)/)?.[1] ?? 0);
  return [
    'First observed ' + first,
    'Occurrences ' + String(pass ? count : count + 1),
  ];
}

function alreadyReported(run: Run, prior: Issue | undefined) {
  const marker = prior?.body?.match(metadata);
  return Boolean(
    marker &&
      (Number(marker[2]) > run.id ||
        (Number(marker[2]) === run.id && Number(marker[3]) >= run.run_attempt))
  );
}

function addResult(
  changes: Map<string, Change>,
  run: Run,
  known: ReadonlyMap<string, Issue>,
  { job, pass, reason }: { job: string; pass: boolean; reason: string }
) {
  const key = resultKey(run.path, run.event, job);
  const prior = known.get(key);
  if (alreadyReported(run, prior)) return;
  if (pass && (!prior || prior.state === 'closed' || changes.has(key))) return;
  const file = run.path.split('/').at(-1) ?? run.path;
  const title = ('[CI] ' + file + ' · ' + job).slice(0, 220);
  const body = [
    ...historyLines(prior, run, pass),
    'Latest ' + run.updated_at + ' · ' + run.event + ' · ' + reason,
    '[Run and logs](' + run.html_url + ') · commit `' + run.head_sha + '`',
    'Inspect `' +
      run.path +
      '` and reproduce the failing step at this revision.',
    '<!-- ci-failure:sha=' + run.head_sha + ' -->',
    '<!-- ci-result:' + key + ' ' + run.id + ' ' + run.run_attempt + ' -->',
  ].join('\n\n');
  changes.set(key, {
    key,
    ...(prior ? { number: prior.number } : {}),
    title,
    body,
    state: pass ? 'closed' : 'open',
  });
}

function scheduledSkip(run: Run) {
  return run.conclusion === 'skipped' && run.event === 'schedule';
}
export function reconcile(
  run: Run,
  jobs: readonly Job[],
  known: ReadonlyMap<string, Issue>
): Change[] {
  const changes = new Map<string, Change>();
  const record = (job: string, pass: boolean, reason: string) =>
    addResult(changes, run, known, { job, pass, reason });
  if (scheduledSkip(run))
    record('workflow execution', false, 'scheduled execution skipped');
  const attempted = jobs.filter(
    (j) => j.conclusion !== 'cancelled' || j.steps?.length
  );
  for (const job of attempted) {
    if (job.conclusion === 'success') record(job.name, true, 'passed');
    else if (red(job.conclusion)) {
      const step = job.steps?.find((s) => s.conclusion && red(s.conclusion));
      record(
        job.name,
        false,
        job.conclusion + (step ? ' during ' + step.name : '')
      );
    }
  }
  retiredShards(run, jobs, known, record);
  if (red(run.conclusion) && !attempted.some((j) => red(j.conclusion)))
    record('workflow execution', false, run.conclusion);
  if (
    run.conclusion === 'success' &&
    jobs.some((j) => j.conclusion === 'success')
  )
    record('workflow execution', true, 'passed');
  return [...changes.values()];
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
    if (
      siblings.length > 0 &&
      siblings.every((j) => j.conclusion === 'success')
    )
      record(name, true, 'all replacement shards passed');
  }
}

export function due(cron: string, start: number, end: number): boolean {
  const expected = Bun.cron.parse(cron, new Date(start));
  return expected !== null && expected.getTime() <= end;
}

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
  for (let page = 1; page <= 100; page++) {
    const value = await api(path + '&per_page=100&page=' + page, guard);
    result.push(value);
    if (items(value).length < 100) return result;
  }
  throw new Error('Pagination limit exceeded for ' + path);
}

async function previousCheckpoint() {
  const history = await api(
    'actions/runs?branch=main&status=success&per_page=100',
    objectOf({
      workflow_runs: arrayOf(
        objectOf({ created_at: isString, path: isString })
      ),
    })
  );
  return history.workflow_runs.find(
    (run) => run.path === '.github/workflows/failure-reconciliation.yml'
  )?.created_at;
}

export async function sweep() {
  const now = scriptClock.now();
  if (!process.env['GITHUB_REPOSITORY'] || !process.env['GH_TOKEN'])
    throw new Error('Repository and token required');
  const previous = await api(
    'actions/workflows/ops-failure-reconciliation.yml/runs?branch=main&status=success&per_page=1',
    objectOf({ workflow_runs: arrayOf(objectOf({ created_at: isString })) })
  );
  const checkpoint =
    previous.workflow_runs[0]?.created_at ?? (await previousCheckpoint());
  const from = checkpoint ? Date.parse(checkpoint) : now - 3600000;
  const known = await readIssues(from);
  const opened = new Set<string>();
  async function apply(changes: Change[]) {
    for (const { key, number, title, body, state } of changes) {
      const result = number
        ? await api('issues/' + number, issueShape, { title, body, state })
        : await api('issues', issueShape, {
            title,
            body,
            labels: ['ci-failure'],
          });
      if (state === 'closed') opened.delete(key);
      else if (
        known.get(key)?.state !== 'open' &&
        !/^\[CI\] (ops-agent-assignment|repair-source|ops-failure-reconciliation)\.yml\b/.test(
          title
        )
      )
        opened.add(key);
      known.set(key, result);
    }
  }
  const runs = await results(from, now, known, apply);
  await schedules({ from, now }, apply, known, runs);
  return opened.size > 0;
}

async function readIssues(from: number) {
  const known = new Map<string, Issue>();
  for (const filter of [
    'state=open',
    'state=closed&since=' + new Date(from - 60000).toISOString(),
  ]) {
    for (const issue of (
      await pages(
        'issues?labels=ci-failure&' + filter,
        arrayOf(issueShape),
        (v) => v
      )
    ).flat()) {
      const key = currentIssueKey(issue.body?.match(metadata)?.[1]);
      if (key && issue.user.login === 'github-actions[bot]' && !known.has(key))
        known.set(key, issue);
    }
  }
  return known;
}

function observable(original: Run, from: number, known: Map<string, Issue>) {
  if (original.head_repository === null) return undefined;
  if (
    original.head_repository &&
    original.head_repository.full_name !== process.env['GITHUB_REPOSITORY']
  )
    return undefined;
  const run = observedRun(original);
  if (Date.parse(run.updated_at) < from - 60000) return undefined;
  if (!run.conclusion || run.conclusion === 'neutral') return undefined;
  if (
    !red(run.conclusion) &&
    !scheduledSkip(run) &&
    ![...known.keys()].some((k) => k.startsWith(scope(run) + '.'))
  )
    return undefined;
  return run;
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
        [{ name: 'source run ' + r.id, conclusion: r.conclusion }],
        known
      )
    );
  for (const run of runs) {
    const id = origin(run)?.[1];
    if (id && run.conclusion)
      await apply(
        reconcile(
          { ...run, event: 'missing-observer', conclusion: 'success' },
          [{ name: 'source run ' + id, conclusion: 'success' }],
          known
        )
      );
    if (run.conclusion && Date.parse(run.updated_at) < from - 60000) continue;
    if (!run.conclusion && !stalled(run, workflowSource(run.path), now))
      continue;
    const status = run.conclusion ? 'success' : 'stalled';
    await apply(
      reconcile(
        { ...run, event: 'completion-' + run.event, conclusion: 'success' },
        [{ name: 'completion', conclusion: status }],
        known
      )
    );
  }
}
async function results(
  from: number,
  now: number,
  known: Map<string, Issue>,
  apply: (changes: Change[]) => Promise<void>
) {
  const runs = await recent(from, now);
  await freshness(runs, { from, now }, known, apply);
  for (const original of runs) {
    const run = observable(original, from, known);
    if (!run) continue;
    const jobs = (
      await pages(
        'actions/runs/' +
          run.id +
          '/attempts/' +
          run.run_attempt +
          '/jobs?filter=latest',
        objectOf({ jobs: arrayOf(jobShape) }),
        (v) => v.jobs
      )
    ).flatMap((v) => v.jobs);
    if (superseded(run, jobs, runs)) continue;
    for (const change of reconcile(run, jobs, known)) {
      if (await applicable(change, run, known.get(change.key)))
        await apply([change]);
    }
  }
  return runs;
}

async function applicable(
  change: Change,
  run: Run,
  previous: Issue | undefined
) {
  if (change.state === 'open' && run.event !== 'workflow_run') return true;
  const prior = previous?.body?.match(
    /<!-- ci-failure:sha=([a-f0-9]{40}) -->/
  )?.[1];
  if (!prior || prior === run.head_sha) return true;
  const comparison = await api(
    'compare/' + prior + '...' + run.head_sha + '?per_page=1',
    objectOf({ status: isString })
  );
  return comparison.status === 'ahead';
}

async function recent(from: number, now: number) {
  const runs = new Map<number, Run>();
  const pending = [{ start: from - 6 * 3600000, end: now }];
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
  const history = await api(
    'actions/workflows/' + file + '/runs?branch=main&event=schedule&per_page=1',
    objectOf({ workflow_runs: arrayOf(objectOf({ created_at: isString })) })
  );
  return (
    history.workflow_runs[0]?.created_at ??
    runs.findLast(
      (item) =>
        item.path === '.github/workflows/' + file && item.event === 'schedule'
    )?.created_at
  );
}
async function schedules(
  { from, now }: { from: number; now: number },
  apply: (changes: Change[]) => Promise<void>,
  known: Map<string, Issue>,
  runs: Run[]
) {
  const dir = '.github/workflows/';
  const delay = grace;
  const schedule = objectOf({
    on: objectOf({ schedule: arrayOf(objectOf({ cron: isString })) }),
  });
  for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
    const run = scheduleRun(dir, file, now);
    let config: unknown;
    try {
      config = Bun.YAML.parse(readFileSync(dir + file, 'utf8'));
    } catch {
      await apply(
        reconcile(
          run,
          [{ name: 'definition', conclusion: 'invalid YAML' }],
          known
        )
      );
      continue;
    }
    if (known.has(scope(run) + '.definition'))
      await apply(
        reconcile(run, [{ name: 'definition', conclusion: 'success' }], known)
      );
    if (!schedule(config)) continue;
    const prior = known.get(scope(run) + '.schedule');
    const start = from - delay;
    if (
      !config.on.schedule.some((s) => due(s.cron, start, now - delay)) &&
      prior?.state !== 'open'
    )
      continue;
    const last = await latestSchedule(file, runs);
    const overdue = config.on.schedule.some((s) =>
      due(s.cron, last ? Date.parse(last) : start, now - delay)
    );
    if (overdue && prior?.state === 'open') continue;
    await apply(
      reconcile(
        run,
        [{ name: 'schedule', conclusion: overdue ? 'overdue' : 'success' }],
        known
      )
    );
  }
}
if (import.meta.main) {
  const work = await sweep();
  const output = process.env['GITHUB_OUTPUT'];
  if (output) appendFileSync(output, `work=${work}\n`);
}
