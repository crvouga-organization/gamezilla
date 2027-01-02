// @io-wall-ok filesystem environment network
import { readdirSync, readFileSync } from 'node:fs';
import {
  arrayOf,
  checked,
  type GuardedType,
  isSafeInteger,
  isString,
  objectOf,
} from './checked-shape';
import { nullable } from './json-narrow';
import { scriptClock } from './script-clock';
import { scheduleDue } from './workflow-schedule';

const directory = '.github/workflows/';
const triggers = objectOf({
  on: objectOf({
    push: objectOf({ branches: arrayOf(isString) }),
    workflow_dispatch: (value): value is null => value === null,
  }),
});

export function eligible(file: string, source: string) {
  if (!/^verify-[a-z0-9-]+\.yml$/.test(file)) return false;
  const workflow = Bun.YAML.parse(source);
  return (
    triggers(workflow) &&
    Object.keys(workflow.on).length === 2 &&
    Object.keys(workflow.on.push).length === 1 &&
    workflow.on.push.branches.length === 1 &&
    workflow.on.push.branches[0] === 'main'
  );
}

const history = objectOf({
  total_count: isSafeInteger,
  workflow_runs: arrayOf(
    objectOf({
      path: isString,
      conclusion: nullable(isString),
      run_attempt: isSafeInteger,
    })
  ),
});
type History = GuardedType<typeof history>;

export function pending(
  files: readonly string[],
  pushes: History,
  manual: History
) {
  for (const page of [pushes, manual]) {
    if (page.total_count !== page.workflow_runs.length)
      throw new Error('Incomplete verification history');
  }
  return files
    .filter((file) => {
      const path = directory + file;
      return (
        !manual.workflow_runs.some((run) => run.path === path) &&
        pushes.workflow_runs.every(
          (run) =>
            run.path !== path ||
            (run.run_attempt === 1 &&
              (run.conclusion === 'skipped' ||
                run.conclusion === 'cancelled' ||
                run.conclusion === 'timed_out'))
        )
      );
    })
    .slice(0, 4);
}

async function api(path: string, dispatch = false) {
  const response = await fetch(
    'https://api.github.com/repos/' +
      process.env['GITHUB_REPOSITORY'] +
      '/' +
      path,
    {
      redirect: 'error',
      signal: scriptClock.timeout(20000),
      headers: {
        Authorization: 'Bearer ' + process.env['GH_TOKEN'],
        'Content-Type': 'application/json',
      },
      ...(dispatch
        ? { method: 'POST', body: JSON.stringify({ ref: 'main' }) }
        : {}),
    }
  );
  if (!response.ok)
    throw new Error('GitHub ' + path + ' returned ' + response.status);
  return response;
}

const scheduledChecks = [
  'verify-browser-contracts.yml',
  'verify-code-scanning.yml',
  'verify-coverage-and-formal-models.yml',
  'verify-dependency-security.yml',
  'verify-exploratory-health.yml',
  'verify-health.yml',
  'verify-live-journeys.yml',
  'verify-mobile-tests.yml',
  'verify-performance.yml',
  'verify-regression-testing.yml',
  'verify-release-journeys.yml',
  'verify-service-objectives.yml',
  'verify-visual-regression.yml',
];
const scheduled = objectOf({
  on: objectOf({
    schedule: arrayOf(objectOf({ cron: isString })),
    workflow_dispatch: (value): value is null => value === null,
  }),
});
const latest = objectOf({
  created_at: isString,
  conclusion: nullable(isString),
});
export function overdue(
  file: string,
  source: string,
  last: GuardedType<typeof latest> | { created_at: string },
  now: number
) {
  if (
    !scheduledChecks.includes(file) ||
    ('conclusion' in last && !last.conclusion)
  )
    return false;
  const workflow = Bun.YAML.parse(source);
  const start = Date.parse(last.created_at);
  return (
    scheduled(workflow) &&
    Object.keys(workflow.on).length === 2 &&
    Number.isFinite(start) &&
    scheduleDue(workflow.on.schedule, { start, now, createdAt: start })
  );
}

async function firstSchedule(file: string) {
  const response = await api('actions/workflows/' + file);
  const workflow = checked(
    objectOf({ created_at: isString, state: isString }),
    await response.json(),
    file
  );
  return workflow.state === 'active' ? workflow : undefined;
}

async function resumeSchedules() {
  const candidates = [];
  const files = new Set(readdirSync(directory));
  for (const file of scheduledChecks) {
    if (!files.has(file)) continue;
    const source = readFileSync(directory + file, 'utf8');
    const response = await api(
      'actions/workflows/' + file + '/runs?branch=main&per_page=1'
    );
    const history = checked(
      objectOf({ total_count: isSafeInteger, workflow_runs: arrayOf(latest) }),
      await response.json(),
      file
    );
    const last =
      history.total_count === 0
        ? await firstSchedule(file)
        : history.workflow_runs[0];
    if (last && overdue(file, source, last, scriptClock.now()))
      candidates.push({ file, at: Date.parse(last.created_at) });
  }
  for (const { file } of candidates.sort((a, b) => a.at - b.at).slice(0, 2))
    await api('actions/workflows/' + file + '/dispatches', true);
}

async function resume() {
  const sha = process.env['GITHUB_SHA'];
  if (!sha || !/^[a-f0-9]{40}$/.test(sha)) throw new Error('Missing main SHA');
  const files = readdirSync(directory).filter(
    (file) =>
      file.startsWith('verify-') &&
      eligible(file, readFileSync(directory + file, 'utf8'))
  );
  if (!files.length) return;
  const tip = checked(
    objectOf({
      sha: isString,
      commit: objectOf({ committer: objectOf({ date: isString }) }),
    }),
    await (await api('commits/main')).json(),
    'main'
  );
  if (
    tip.sha !== sha ||
    !(scriptClock.now() - Date.parse(tip.commit.committer.date) >= 10 * 60000)
  )
    return;
  async function runs(event: string) {
    const response = await api(
      'actions/runs?branch=main&head_sha=' +
        sha +
        '&per_page=100&event=' +
        event
    );
    return checked(history, await response.json(), event);
  }
  const filesToResume = pending(
    files,
    await runs('push'),
    await runs('workflow_dispatch')
  );
  for (const file of filesToResume) {
    const ref = await api('git/ref/heads/main');
    if (
      checked(
        objectOf({ object: objectOf({ sha: isString }) }),
        await ref.json(),
        'main'
      ).object.sha !== sha
    )
      return;
    await api('actions/workflows/' + file + '/dispatches', true);
  }
}
if (import.meta.main) {
  await resume();
  await resumeSchedules();
}
