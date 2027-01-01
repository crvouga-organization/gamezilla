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
if (import.meta.main) await resume();
