import { expect, test } from 'bun:test';
import {
  DEFAULT_RELEASE_THRESHOLDS,
  evaluateReleaseTelemetry,
  formatReleaseTelemetryReport,
  isRevertCommitSubject,
  parseReleasePages,
  summarizeCommitHistory,
  summarizeDeployRuns,
} from './release-telemetry';

test('isRevertCommitSubject recognizes GitHub and conventional reverts only at start', () => {
  expect(isRevertCommitSubject('Revert "Add feature" (#123)')).toBe(true);
  expect(isRevertCommitSubject('revert: roll back broken flag')).toBe(true);
  expect(isRevertCommitSubject('Revert bad commit')).toBe(true);
  expect(isRevertCommitSubject('Do not revert healthy canary metrics')).toBe(
    false
  );
  expect(isRevertCommitSubject('Handle irreversible state')).toBe(false);
});

test('summarizeCommitHistory handles empty, healthy, and revert-heavy commit logs', () => {
  expect(summarizeCommitHistory([])).toEqual({
    totalCommits: 0,
    revertCount: 0,
    revertRate: 0,
    revertShas: [],
  });

  const healthy = summarizeCommitHistory([
    { sha: 'aaa1', subject: 'feat: add canary' },
    { sha: 'aaa2', subject: 'fix: tighten readiness' },
    { sha: 'aaa3', subject: 'Revert "broken change" (#99)' },
  ]);
  expect(healthy.totalCommits).toBe(3);
  expect(healthy.revertCount).toBe(1);
  expect(healthy.revertShas).toEqual(['aaa3']);
  expect(healthy.revertRate).toBeCloseTo(1 / 3);
});

test('summarizeDeployRuns aggregates releases, failures, canary failures, and rollbacks', () => {
  const summary = summarizeDeployRuns([
    { kind: 'release', conclusion: 'success', canaryFailed: false },
    { kind: 'release', conclusion: 'failure', canaryFailed: true },
    { kind: 'release', conclusion: 'success', canaryFailed: false },
    { kind: 'rollback', conclusion: 'success' },
  ]);
  expect(summary).toEqual({
    releaseCount: 3,
    releaseFailures: 1,
    rollbackCount: 1,
    canaryFailures: 1,
    retriedReleases: 0,
    canaryUnknown: 0,
    releaseCancelled: 0,
    rollbackCancelled: 0,
    rollbackFailures: 0,
    rollbackRate: 1 / 3,
  });
});

test('evaluateReleaseTelemetry enforces sample minimum, flags rate breaches, and emits warnings', () => {
  const smallSample = evaluateReleaseTelemetry(
    summarizeCommitHistory([{ sha: 'r1', subject: 'Revert "one" (#1)' }]),
    summarizeDeployRuns([{ kind: 'rollback', conclusion: 'success' }])
  );
  expect(smallSample.ok).toBe(true);
  expect(smallSample.breaches).toEqual([]);

  const breached = evaluateReleaseTelemetry(
    summarizeCommitHistory([
      { sha: 'c1', subject: 'a' },
      { sha: 'c2', subject: 'b' },
      { sha: 'c3', subject: 'c' },
      { sha: 'c4', subject: 'd' },
      { sha: 'c5', subject: 'Revert "e" (#5)' },
    ]),
    summarizeDeployRuns([
      { kind: 'release', conclusion: 'success', canaryFailed: false },
      { kind: 'release', conclusion: 'failure', canaryFailed: true },
      { kind: 'release', conclusion: 'success', canaryFailed: false },
      { kind: 'release', conclusion: 'success', canaryFailed: false },
      { kind: 'release', conclusion: 'success', canaryFailed: false },
      { kind: 'rollback', conclusion: 'success' },
    ]),
    DEFAULT_RELEASE_THRESHOLDS
  );
  expect(breached.ok).toBe(false);
  expect(breached.breaches).toHaveLength(2);
  expect(breached.breaches[0]).toContain('Revert rate 20.0%');
  expect(breached.breaches[1]).toContain('Rollback rate 20.0%');
  expect(breached.warnings).toHaveLength(2);
});

test('formatReleaseTelemetryReport produces concise readable output', () => {
  const history = summarizeCommitHistory([
    { sha: 'c1', subject: 'feat: safe deploy' },
  ]);
  const deploys = summarizeDeployRuns([
    { kind: 'release', conclusion: 'success', canaryFailed: false },
  ]);
  const evaluation = evaluateReleaseTelemetry(history, deploys);
  const formatted = formatReleaseTelemetryReport(history, deploys, evaluation);
  expect(formatted).toContain('Commits: 1 total, 0 reverts (0.0%)');
  expect(formatted).toContain(
    'Completed workflows: 1 releases (0 failed, 0 retried, 0 canary failed), 0 successful rollback runs (0.0%)'
  );
  expect(formatted).toContain('Revert and rollback thresholds: OK');
});

const observed = {
  id: 50895486912,
  head_branch: 'main',
  path: '.github/workflows/deploy-web.yml',
  status: 'completed',
  event: 'push',
  display_title: 'Deploy Web · push',
  run_attempt: 1,
  conclusion: 'success',
};

function page(runs: readonly unknown[], total = runs.length) {
  return JSON.stringify({ total_count: total, workflow_runs: runs });
}

test('completed Release history preserves reruns and cannot infer canary results', () => {
  const first = page([observed, { ...observed, id: 2, run_attempt: 2 }], 4);
  const second = page(
    [
      { ...observed, id: 3, conclusion: 'failure' },
      {
        ...observed,
        id: 4,
        display_title: 'Repair Rollback',
        path: '.github/workflows/repair-rollback.yml',
        event: 'workflow_dispatch',
      },
    ],
    4
  );
  const summary = summarizeDeployRuns(parseReleasePages(first + '\n' + second));
  expect(summary).toMatchObject({
    releaseCount: 3,
    releaseFailures: 1,
    rollbackCount: 1,
    retriedReleases: 1,
    canaryFailures: null,
  });
  expect(
    formatReleaseTelemetryReport(
      summarizeCommitHistory([]),
      summary,
      evaluateReleaseTelemetry(summarizeCommitHistory([]), summary)
    )
  ).toContain('canary failures unavailable');
});

test('unavailable, truncated, duplicated and ambiguous Release histories fail closed', () => {
  for (const raw of [
    '',
    page([observed], 2),
    page([observed, observed]),
    page([{ ...observed, head_branch: 'other' }]),
    page([{ ...observed, event: 'workflow_dispatch' }]),
    page([{ ...observed, conclusion: null }]),
    page([{ ...observed, path: '.github/workflows/repair-rollback.yml' }]),
    page([
      {
        ...observed,
        event: 'workflow_dispatch',
        display_title: 'Repair Rollback',
      },
    ]),
    page([{ ...observed, run_attempt: 0 }]),
  ]) {
    expect(() => parseReleasePages(raw)).toThrow();
  }
  expect(parseReleasePages(page([]))).toEqual([]);
});

test('cancelled runs and failed rollback attempts cannot manufacture a rollback breach', () => {
  const deploys = summarizeDeployRuns([
    ...Array.from({ length: 5 }, () => ({
      kind: 'release' as const,
      conclusion: 'cancelled' as const,
    })),
    { kind: 'rollback', conclusion: 'failure' },
    { kind: 'rollback', conclusion: 'cancelled' },
  ]);
  expect(deploys).toMatchObject({
    releaseCount: 0,
    releaseCancelled: 5,
    rollbackCount: 0,
    rollbackFailures: 1,
    rollbackCancelled: 1,
  });
  const result = evaluateReleaseTelemetry(summarizeCommitHistory([]), deploys);
  expect(result.breaches).toEqual([]);
  expect(result.warnings.join(' ')).toContain('failed rollback');
});

test('unknown canary evidence preserves confirmed failures', () => {
  const deploys = summarizeDeployRuns([
    { kind: 'release', conclusion: 'failure', canaryFailed: true },
    { kind: 'release', conclusion: 'success' },
  ]);
  expect(deploys).toMatchObject({ canaryFailures: 1, canaryUnknown: 1 });
  expect(
    evaluateReleaseTelemetry(summarizeCommitHistory([]), deploys).warnings.join(
      ' '
    )
  ).toContain('failed canary');
});
