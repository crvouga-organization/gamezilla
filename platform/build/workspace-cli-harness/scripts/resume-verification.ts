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
import { recoverable, repeatsSchedule } from './failure-workflow-history';
import { nullable } from './json-narrow';
import { scriptClock } from './script-clock';
import { type Run, recoveryDelay, runShape } from './workflow-evidence';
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

// Observer-backed workflows (verify-regression-testing.yml and
// verify-exploratory-testing.yml) are omitted on purpose: a dispatch made
// with GITHUB_TOKEN creates the run but GitHub does not emit workflow_run
// for it, so ops-regression-findings.yml / ops-exploratory-findings.yml
// never run and failure-reconciliation files a missing-observer issue for
// every resumed run. Their own schedules still run and are observed.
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
  'verify-release-journeys.yml',
  'verify-service-objectives.yml',
  'verify-visual-regression.yml',
];
const scheduled = objectOf({
  on: objectOf({ schedule: arrayOf(objectOf({ cron: isString })) }),
});

export function missedSince(
  source: string,
  runs: readonly Run[],
  createdAt: number,
  now: number
) {
  const workflow: unknown = Bun.YAML.parse(source);
  if (!recoverable(workflow) || !scheduled(workflow)) return undefined;
  const same = runs.filter(
    (run) => run.event === 'schedule' || repeatsSchedule(run)
  );
  if (same.some((run) => !run.conclusion)) return undefined;
  const start = Math.max(
    createdAt,
    ...same.map((run) => Date.parse(run.created_at))
  );
  return scheduleDue(workflow.on.schedule, {
    start,
    now,
    createdAt,
    allowance: recoveryDelay,
  })
    ? start
    : undefined;
}

export async function resumeSchedules() {
  const candidates: { file: string; at: number }[] = [];
  const problems: unknown[] = [];
  for (const file of readdirSync(directory)) {
    if (!/\.ya?ml$/.test(file)) continue;
    const source = readFileSync(directory + file, 'utf8');
    if (!recoverable(Bun.YAML.parse(source))) continue;
    try {
      const path = 'actions/workflows/' + file;
      const workflow = checked(
        objectOf({ created_at: isString, state: isString }),
        await (await api(path)).json(),
        file
      );
      if (workflow.state !== 'active') continue;
      const page = checked(
        objectOf({ workflow_runs: arrayOf(runShape) }),
        await (await api(path + '/runs?branch=main&per_page=30')).json(),
        file
      );
      const at = missedSince(
        source,
        page.workflow_runs.map((run) => ({
          ...run,
          conclusion: run.conclusion ?? '',
        })),
        Date.parse(workflow.created_at),
        scriptClock.now()
      );
      if (at !== undefined) candidates.push({ file, at });
    } catch (error) {
      problems.push(error);
    }
  }
  for (const { file } of candidates.sort((a, b) => a.at - b.at)) {
    try {
      await api('actions/workflows/' + file + '/dispatches', true);
      process.stdout.write('Started overdue ' + file + '\n');
    } catch (error) {
      problems.push(error);
    }
  }
  if (problems.length)
    throw new AggregateError(problems, 'Some overdue schedules did not start');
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
  try {
    await resume();
  } finally {
    await resumeSchedules();
  }
}
