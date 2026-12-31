import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { present } from '@platform/assert-shared/present';
import {
  arrayOf,
  checked,
  isAny,
  isString,
  objectOf,
  recordOf,
} from './checked-shape';
import { runScope } from './factory-scope-fixture';
import { fieldOf, parseWorkflowYaml } from './workflow-yaml';

const WORKFLOWS = join(import.meta.dirname, '../../../../.github/workflows');
const read = (file: string) =>
  parseWorkflowYaml(readFileSync(join(WORKFLOWS, file), 'utf8'), file);

const gate = checked(
  objectOf({
    on: objectOf({
      workflow_run: objectOf({ workflows: arrayOf(isString) }),
    }),
    jobs: objectOf({
      'pr-checks': objectOf({
        if: isString,
        steps: arrayOf(objectOf({ with: recordOf(isAny) })),
      }),
    }),
  }),
  read('pr-checks.yml'),
  'pr-checks.yml'
);
const script = checked(
  isString,
  present(gate.jobs['pr-checks'].steps[0], 'the pr-checks step').with['script'],
  'the pr-checks script'
);

type Run = {
  id: number;
  workflow_id: number;
  name: string;
  path: string;
  event: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  run_attempt: number;
  created_at?: string;
  html_url: string;
};

type Status = {
  sha: string;
  context: string;
  state: string;
  description: string;
  target_url: string;
};

const FILES: Readonly<Record<string, string>> = {
  'Verify PR': 'verify-pr.yml',
  'UI Quality': 'ui-quality.yml',
  Mobile: 'mobile.yml',
  'Factory Scope': 'factory-scope.yml',
};

function run(
  name: string,
  conclusion: string | null,
  over: Partial<Run> = {}
): Run {
  const id = over.id ?? Object.keys(FILES).indexOf(name) + 1;
  return {
    id,
    workflow_id: Object.keys(FILES).indexOf(name) + 1,
    name: `${name} · pr #7`,
    path: `.github/workflows/${present(FILES[name], name)}`,
    event: 'pull_request',
    head_sha: 'abc',
    status: conclusion === null ? 'in_progress' : 'completed',
    conclusion,
    run_attempt: 1,
    html_url: `https://example.test/${String(id)}`,
    ...over,
  };
}

async function verdict(
  finished: Run,
  listed: readonly Run[]
): Promise<Status | undefined> {
  const statuses: Status[] = [];
  const queries: unknown[] = [];
  await runInNewContext(`(async () => {${script}})()`, {
    Date: { parse: Date.parse, now: () => Date.parse('2026-12-01T00:01:30Z') },
    context: {
      repo: { owner: 'o', repo: 'r' },
      payload: { workflow_run: finished },
    },
    core: { info: () => undefined },
    github: {
      paginate: (_endpoint: unknown, query: unknown) => {
        queries.push(query);
        return Promise.resolve(listed);
      },
      rest: {
        actions: { listWorkflowRunsForRepo: () => undefined },
        repos: {
          createCommitStatus: (status: Status) => {
            statuses.push(status);
            return Promise.resolve();
          },
        },
      },
    },
  });
  if (statuses.length > 0)
    expect(queries).toEqual([
      expect.objectContaining({
        head_sha: finished.head_sha,
        event: finished.event,
      }),
    ]);
  return statuses[0];
}

// regression: pr-merged-with-red-check
test('a failed check blocks the pull request even when it is not required by name', async () => {
  const failed = run('UI Quality', 'failure');
  const status = await verdict(failed, [run('Verify PR', 'success'), failed]);
  expect(status).toMatchObject({
    sha: 'abc',
    context: 'pr-checks',
    state: 'failure',
    description: 'Failed: UI Quality',
    target_url: failed.html_url,
  });
});

test.each([
  'cancelled',
  'timed_out',
  'action_required',
  'startup_failure',
  'stale',
])('a check that ended as %s does not pass', async (conclusion) => {
  const ended = run('Mobile', conclusion);
  const status = await verdict(ended, [run('Verify PR', 'success'), ended]);
  expect(status?.state).toBe('failure');
});

test('a check that is still running keeps the pull request waiting', async () => {
  const done = run('Verify PR', 'success');
  const status = await verdict(done, [done, run('UI Quality', null)]);
  expect(status).toMatchObject({
    state: 'pending',
    description: 'Waiting for UI Quality',
  });
});

test('a check the change does not need cannot hold the pull request back', async () => {
  const done = run('Verify PR', 'success');
  expect((await verdict(done, [done]))?.state).toBe('success');
  const skipped = run('Mobile', 'skipped');
  expect((await verdict(done, [done, skipped]))?.state).toBe('success');
});

test('nothing passes before the verification run exists', async () => {
  const early = run('UI Quality', 'success');
  expect(await verdict(early, [early])).toMatchObject({
    state: 'pending',
    description: 'Waiting for verify-pr.yml',
  });
});

test('a newer run or attempt replaces an older failure', async () => {
  const verify = run('Verify PR', 'success');
  const old = run('UI Quality', 'cancelled', { id: 10 });
  const newer = run('UI Quality', 'success', { id: 11 });
  expect((await verdict(newer, [newer, old, verify]))?.state).toBe('success');
  const retried = run('UI Quality', 'success', { id: 10, run_attempt: 2 });
  expect((await verdict(retried, [old, verify]))?.state).toBe('success');
  const again = run('UI Quality', null, { id: 10, run_attempt: 2 });
  expect((await verdict(old, [again, verify]))?.state).toBe('pending');
});

test('the finished run counts even when the listing has not caught up', async () => {
  const finished = run('UI Quality', 'success');
  const stale = run('UI Quality', null);
  expect(
    (await verdict(finished, [run('Verify PR', 'success'), stale]))?.state
  ).toBe('success');
});

test('a queue verdict waits for all three checks at the exact event and revision', async () => {
  const queue = { event: 'merge_group', head_sha: 'combined' };
  const verify = run('Verify PR', 'success', queue);
  const ui = run('UI Quality', 'success', queue);
  const scope = run('Factory Scope', 'success', queue);
  const all = [verify, ui, scope];
  for (const required of all) {
    const others = all.filter((item) => item !== required);
    const first = present(others[0], 'other workflow');
    const stale = [
      { ...required, event: 'pull_request' },
      { ...required, head_sha: 'old' },
    ];
    expect((await verdict(first, [...others, ...stale]))?.state).toBe(
      'pending'
    );
    for (const conclusion of ['cancelled', 'failure', 'skipped', 'neutral'])
      expect((await verdict({ ...required, conclusion }, others))?.state).toBe(
        'failure'
      );
    expect(await verdict(required, others)).toMatchObject({
      state: 'success',
      sha: 'combined',
      context: 'pr-checks',
    });
  }
  const again = { ...ui, run_attempt: 2, status: 'queued', conclusion: null };
  expect((await verdict(ui, [...all, again]))?.state).toBe('pending');
});

test('ready time includes the first admission and superseded attempts on this SHA', async () => {
  const old = run('Verify PR', 'cancelled', {
    created_at: '2026-12-01T00:00:00Z',
  });
  const fresh = run('Verify PR', 'success', {
    id: 20,
    created_at: '2026-12-01T00:01:00Z',
  });
  const other = {
    ...old,
    head_sha: 'different',
    created_at: '2026-11-30T00:00:00Z',
  };
  expect((await verdict(fresh, [other, old]))?.description).toBe(
    'All checks passed in 90s (pull_request)'
  );
});

test('only pull request and queue completions allocate a verdict runner', () => {
  expect(gate.jobs['pr-checks'].if).toBe(
    "github.event.workflow_run.event == 'pull_request' || github.event.workflow_run.event == 'merge_group'"
  );
});

test('scheduled and manual runs report nothing', async () => {
  for (const event of ['schedule', 'workflow_dispatch', 'push'])
    expect(
      await verdict(run('UI Quality', 'failure', { event }), [])
    ).toBeUndefined();
});

test('every workflow that runs on a pull request reports to the verdict', () => {
  const names = readdirSync(WORKFLOWS)
    .filter((file) => /\.ya?ml$/.test(file))
    .map(read)
    .filter((workflow) =>
      ['pull_request', 'merge_group'].some(
        (event) => fieldOf(workflow['on'], event) !== undefined
      )
    )
    .map((workflow) => workflow['name']);
  expect(gate.on.workflow_run.workflows.toSorted()).toEqual(
    names.map(String).toSorted()
  );
});

test('factory-scope accepts the workflow_run verdict workflow', () => {
  const proposed = readFileSync(join(WORKFLOWS, 'pr-checks.yml'), 'utf8');
  expect(
    runScope({
      files: [{ filename: '.github/workflows/pr-checks.yml' }],
      proposed,
    })
  ).toBe(0);
});
