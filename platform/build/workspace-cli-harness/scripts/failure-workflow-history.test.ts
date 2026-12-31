import { expect, test } from 'bun:test';
import { reconcile } from './failure-reconciliation';
import {
  currentIssueKey,
  currentRun,
  resultScope,
} from './failure-workflow-history';
import { missingObservers, type Run } from './workflow-evidence';

const run: Run = {
  id: 11,
  path: '.github/workflows/deploy.yml',
  name: 'Release',
  head_sha: 'a'.repeat(40),
  html_url: 'https://github.com/example/repo/actions/runs/11',
  event: 'push',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:01:00Z',
  conclusion: 'success',
  run_attempt: 1,
};
const dir = '.github/workflows/';
const moves = [
  [
    'exploratory-testing',
    'schedule',
    'exploratory-testing:findings',
    'ops-exploratory-findings',
    'workflow_run',
  ],
  [
    'regression-testing',
    'schedule',
    'regression-testing:resolve',
    'ops-regression-findings',
    'workflow_run',
  ],
  [
    'competitive',
    'schedule',
    'Report',
    'ops-competitive-intelligence',
    'schedule',
  ],
  ['deploy', 'push', 'Build and upload release', 'deploy-web', 'push'],
  [
    'production-smoke',
    'workflow_run',
    'Recovery',
    'repair-production',
    'workflow_run',
  ],
  [
    'production-smoke',
    'workflow_run',
    'Verify recovery',
    'verify-recovery',
    'workflow_run',
  ],
  [
    'mobile-ota',
    'push',
    'Verify published mobile archive',
    'verify-mobile-ota',
    'workflow_run',
  ],
  [
    'deploy',
    'workflow_dispatch',
    'Roll production back',
    'repair-rollback',
    'workflow_dispatch',
  ],
  [
    'infra-drift',
    'schedule',
    'Check (1/2)',
    'verify-infrastructure-drift',
    'schedule',
  ],
] as const;
test('a later matching pass closes the same issue across moves and trigger changes', () => {
  for (const [source, trigger, job, target, event] of moves) {
    const path = dir + source + '.yml';
    const key =
      resultScope(path, trigger) +
      '.' +
      encodeURIComponent(job).replaceAll('-', '%2D');
    const normalized = currentIssueKey(key);
    if (!normalized) throw Error('missing migration');
    expect(currentIssueKey(normalized)).toBe(normalized);
    const known = new Map([
      [
        normalized,
        {
          body: '<!-- ci-result:' + key + ' 10 1 -->',
          state: 'open',
          number: 42,
        },
      ],
    ]);
    const green = { ...run, event, path: dir + target + '.yml' };
    const passed = [{ name: job, conclusion: 'success' }];
    expect(reconcile(green, passed, known)).toMatchObject([
      { number: 42, state: 'closed', key: normalized },
    ]);
    expect(reconcile({ ...green, event: 'other' }, passed, known)).toEqual([]);
    const failed = currentRun({
      ...run,
      path,
      event: trigger,
      conclusion: 'failure',
    });
    expect(
      reconcile(failed, [{ name: job, conclusion: 'failure' }], known)
    ).toMatchObject([{ number: 42, state: 'open', key: normalized }]);
  }
  expect(currentIssueKey('garbage%5D.%')).toBeUndefined();
});
test('in-flight web releases only expect their original observers', () => {
  const source = currentRun(run);
  const seen = currentRun({
    ...run,
    path: dir + 'production-smoke.yml',
    name: 'Production Smoke',
    event: 'workflow_run',
    id: 12,
    display_title: 'Production Smoke · source run 11 · ' + run.head_sha,
  });
  const paths = [
    dir + 'verify-production-smoke.yml',
    dir + 'verify-release-integrity.yml',
    dir + 'new-observer.yml',
  ];
  const expected = new Map([['Deploy Web', paths]]);
  const now = Date.parse(run.updated_at) + 46 * 60000;
  expect(
    missingObservers([source, seen], expected, now - 120000, now).map(
      (r) => r.path
    )
  ).toEqual([dir + 'verify-release-integrity.yml']);
  expect(
    missingObservers(
      [{ ...source, name: 'Deploy Web' }],
      expected,
      now - 120000,
      now
    ).map((r) => r.path)
  ).toEqual(paths);
});

test('the retired full unit suite needs every replacement scope to recover', () => {
  const original = {
    ...run,
    path: dir + 'verify-full-unit-tests.yml',
    event: 'schedule',
    conclusion: 'failure',
  };
  const [failed] = reconcile(
    original,
    [{ name: 'Full Unit Tests', conclusion: 'failure' }],
    new Map()
  );
  if (!failed) throw Error('expected an issue');
  const key = currentIssueKey(failed.key);
  if (!key) throw Error('expected a migrated issue');
  const known = new Map([[key, { number: 42, body: failed.body }]]);
  const source = currentRun({
    ...run,
    path: dir + 'verify-source.yml',
    event: 'workflow_dispatch',
    id: 15,
  });
  const jobs = ['Fast unit tests', 'Other unit tests', 'Game Tests'].map(
    (name) => ({ name, conclusion: 'success' })
  );
  expect(reconcile(source, jobs.slice(0, 2), known)).toEqual([]);
  expect(reconcile(source, jobs, known)).toMatchObject([
    { state: 'closed', number: 42 },
  ]);
  expect(
    reconcile(source, [{ name: 'Contracts', conclusion: 'skipped' }], known)
  ).toMatchObject([{ state: 'open' }]);
});
