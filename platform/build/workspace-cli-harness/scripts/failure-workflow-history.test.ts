import { expect, test } from 'bun:test';
import { reconcile } from './failure-reconciliation-report';
import { currentIssueKey, resultKey } from './failure-workflow-history';
import { skipDisplacedRun, superseded } from './verification-replacement';
import { scheduleObserved } from './workflow-schedule';

test('only equivalent verification triggers share active issues', () => {
  for (const [file, trigger, same] of [
    ['verify-source', 'push', true],
    ['verify-typecheck', 'push', true],
    ['verify-lint', 'push', true],
    ['verify-unit-tests', 'push', true],
    ['verify-contracts', 'push', true],
    ['verify-health', 'schedule', true],
    ['verify-live-journeys', 'schedule', true],
    ['verify-live-journey-diagnostics', 'schedule', false],
    ['ops-resume-verification', 'schedule', true],
    ['ops-failure-reconciliation', 'schedule', true],
    ['ops-agent-assignment', 'schedule', false],
    ['verify-browser-journeys', 'schedule', false],
    ['verify-randomized-tests', 'schedule', false],
    ['deploy-web', 'push', false],
  ] as const) {
    const path = '.github/workflows/' + file + '.yml';
    const manual = resultKey(path, 'workflow_dispatch', 'check');
    expect(currentIssueKey(manual)).toBe(manual);
    expect(manual === resultKey(path, trigger, 'check')).toBe(same);
  }
  expect(currentIssueKey('garbage%5D.%')).toBeUndefined();
});

test('a behavioral shard needs a passing task graph to retire its former unnamed step', () => {
  const behavior = {
    id: 10,
    head_sha: 'a'.repeat(40),
    html_url: '',
    event: 'push',
    created_at: '',
    updated_at: '',
    conclusion: 'failure',
    run_attempt: 1,
    path: '.github/workflows/verify-behavioral-tests.yml',
  };
  const job = (name: string, step: string, conclusion: string) => ({
    name,
    conclusion,
    steps: [{ name: step, conclusion }],
  });
  const old =
    'Run export VERIFICATION_IMAGE="${ImageOS:-linux}-${ImageVersion:-$GITHUB_RUN_ID}-$RUNNER_ARCH"';
  const alerts = reconcile(
    behavior,
    [job('Behavior (0)', old, 'failure')],
    new Map()
  );
  const known = new Map(
    alerts.map(({ key, body }) => [key, { number: 42, body }])
  );
  const check = (name: string, step: string, conclusion: string) =>
    reconcile(
      { ...behavior, id: 11, conclusion },
      [job(name, step, conclusion)],
      known
    ).filter((c) => c.state === 'closed');
  expect(check('Behavior (1)', 'Run the task graph', 'success')).toEqual([]);
  expect(check('Behavior (0)', 'Set up job', 'success')).toEqual([]);
  expect(check('Behavior (0)', 'Run the task graph', 'failure')).toEqual([]);
  expect(
    check('Behavior (0)', 'Run the task graph', 'success').map((c) => c.number)
  ).toEqual([42]);
});

test('only successful equivalent checks cover a missed schedule', () => {
  const run = {
    id: 10,
    head_sha: 'a'.repeat(40),
    html_url: '',
    event: 'workflow_dispatch',
    created_at: '',
    updated_at: '',
    conclusion: 'success',
    run_attempt: 1,
    path: '.github/workflows/verify-health.yml',
  };
  expect(scheduleObserved(run)).toBeTrue();
  expect(
    scheduleObserved({
      ...run,
      path: '.github/workflows/verify-live-journeys.yml',
    })
  ).toBeTrue();
  const assignment = {
    ...run,
    path: '.github/workflows/ops-agent-assignment.yml',
  };
  expect(scheduleObserved(assignment)).toBeFalse();
  expect(
    scheduleObserved({
      ...assignment,
      display_title: 'Ops Agent Assignment · targeted',
    })
  ).toBeFalse();
  expect(
    scheduleObserved({
      ...assignment,
      display_title: 'Ops Agent Assignment · queue',
    })
  ).toBeTrue();
  expect(scheduleObserved({ ...run, conclusion: 'failure' })).toBeFalse();
  expect(
    scheduleObserved({
      ...run,
      path: '.github/workflows/verify-randomized-tests.yml',
    })
  ).toBeFalse();
  expect(
    scheduleObserved({ ...run, path: '.github/workflows/deploy-web.yml' })
  ).toBeFalse();
});

test.each([
  ['Typecheck', 'verify-typecheck.yml'],
  ['Lint', 'verify-lint.yml'],
  ['Other unit tests', 'verify-unit-tests.yml'],
  ['Contracts', 'verify-contracts.yml'],
])(
  'a passing %s in its own workflow closes only the issue it left in Verify Source',
  (check, file) => {
    const run = {
      id: 10,
      head_sha: 'a'.repeat(40),
      html_url: '',
      event: 'push',
      created_at: '',
      updated_at: '',
      conclusion: 'failure',
      run_attempt: 1,
      path: '.github/workflows/' + file,
    };
    const job = (name: string, conclusion: string) => ({
      name,
      conclusion,
      steps: [{ name: 'Run the task graph', conclusion }],
    });
    const encode = (value: string) =>
      encodeURIComponent(value).replaceAll('-', '%2D');
    const stored = (name: string) =>
      encode(JSON.stringify(['.github/workflows/verify-source.yml', 'push'])) +
      '.' +
      encode(name + ' / Run the task graph');
    const known = new Map(
      [check, 'Architecture'].map((name, index) => {
        const key = currentIssueKey(stored(name)) ?? '';
        const body = `<!-- ci-result:${stored(name)} 9 1 ${'b'.repeat(40)} - -->`;
        return [key, { number: index + 1, body }];
      })
    );
    const after = (conclusion: string) =>
      reconcile({ ...run, conclusion }, [job(check, conclusion)], known).map(
        ({ number, state }) => ({ number, state })
      );
    expect(after('failure')).toEqual([{ number: 1, state: 'open' }]);
    expect(after('success')).toEqual([{ number: 1, state: 'closed' }]);
  }
);

test('the serialized release journeys retain the previous failure identity', () => {
  const path = '.github/workflows/verify-release-journeys.yml';
  const previous =
    'Journeys / Run bun run product/infrastructure/infra-secrets-server/scripts/secrets-run.ts --fixture -- bunx turbo run --continue=dependencies-successful --concurrency=2 --output-logs=errors-only @apps/stack#test:release-journeys:{0..2}';
  const key = resultKey(path, 'schedule', 'Journeys / Run release journeys');
  expect(resultKey(path, 'workflow_dispatch', previous)).toBe(key);
  expect(resultKey(path, 'schedule', 'Journeys / Set up job')).not.toBe(key);
});

test('only a newer queue sweep replaces a displaced assignment before work starts', () => {
  const prior = {
    id: 10,
    head_sha: 'a'.repeat(40),
    html_url: '',
    created_at: '',
    updated_at: '',
    run_attempt: 1,
    event: 'issues',
    path: '.github/workflows/ops-agent-assignment.yml',
    display_title: 'Ops Agent Assignment · queue',
    conclusion: 'cancelled',
  };
  const next = {
    ...prior,
    id: 11,
    event: 'workflow_dispatch',
    conclusion: 'success',
  };
  const targeted = {
    ...next,
    display_title: 'Ops Agent Assignment · targeted',
  };
  expect(superseded(prior, [], [next])).toBe(true);
  expect(superseded(prior, [], [{ ...prior, id: 11 }])).toBe(false);
  expect(superseded(prior, [], [targeted])).toBe(false);
  expect(superseded(targeted, [], [{ ...next, id: 12 }])).toBe(false);
  expect(superseded(prior, [], [])).toBe(false);
  const step = { name: 'Assign', conclusion: 'cancelled' };
  expect(superseded(prior, [{ ...step, steps: [step] }], [next])).toBe(false);
});

test('jobless verification cancellations wait for the next overlapping scan', () => {
  const cancelled = {
    id: 10,
    head_sha: 'a'.repeat(40),
    html_url: '',
    event: 'push',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:01:00Z',
    run_attempt: 1,
    path: '.github/workflows/verify-source.yml',
    conclusion: 'cancelled',
  };
  const at = Date.parse(cancelled.updated_at);
  expect(skipDisplacedRun(cancelled, [], [], at - 1)).toBe(true);
  expect(skipDisplacedRun(cancelled, [], [], at + 59_999)).toBe(true);
  expect(skipDisplacedRun(cancelled, [], [], at + 60_000)).toBe(false);
  expect(
    superseded(cancelled, [], [{ ...cancelled, id: 11, conclusion: '' }])
  ).toBe(true);
  expect(superseded(cancelled, [], [])).toBe(false);
  const step = { name: 'Build', conclusion: 'cancelled' };
  expect(
    skipDisplacedRun(cancelled, [{ ...step, steps: [step] }], [], at)
  ).toBe(false);
  expect(
    skipDisplacedRun(
      { ...cancelled, path: '.github/workflows/deploy-web.yml' },
      [],
      [],
      at
    )
  ).toBe(false);
  expect(
    skipDisplacedRun({ ...cancelled, conclusion: 'failure' }, [], [], at)
  ).toBe(false);
});
