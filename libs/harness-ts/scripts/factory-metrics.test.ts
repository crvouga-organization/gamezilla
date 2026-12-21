import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { collectFactoryMetrics, metricsMarkdown } from './factory-metrics';
import {
  agentMetrics,
  ciHistoryMetrics,
  coverageMetrics,
  deploymentMetrics,
  verificationMetrics,
} from './factory-outcomes';
import { shardMetrics, turboMetrics } from './factory-samples';

function run(
  startTime: number,
  exitCode: number,
  status = 'MISS',
  hash = 'original'
) {
  const execution = { startTime, endTime: startTime + 17, exitCode };
  return {
    id: String(startTime),
    execution: { ...execution, endTime: startTime + 20 },
    tasks: [{ taskId: 'secret#test', hash, cache: { status }, execution }],
  };
}

test('correlates subsequent task recovery in execution order without attributing cached or changed inputs to flakes', () => {
  const result = turboMetrics([
    run(60, 0),
    run(0, 1),
    run(21, 0, 'HIT'),
    run(90, 1, 'MISS', 'other'),
    run(120, 143),
  ]);
  expect(result.completedRuns).toEqual({ matched: 2, total: 4, rate: 0.5 });
  expect(result.incompleteRuns).toBe(1);
  expect(result.firstFailedTaskMs).toEqual({ samples: 2, p50: 17, p95: 17 });
  expect(result.taskRecovery).toEqual({
    unresolved: 1,
    untilNextPassingRunMs: { samples: 1, p50: 60, p95: 60 },
  });
  expect(result.sameHashTestsWithMixedOutcomes.rate).toBe(1);
  expect(
    turboMetrics([run(0, 1), run(20, 0, 'MISS', 'changed')])
      .sameHashTestsWithMixedOutcomes.rate
  ).toBeNull();
  expect(turboMetrics([run(0, 1), run(5, 0)]).taskRecovery.unresolved).toBe(1);
  expect(() => turboMetrics([run(0, 1), run(0, 1)])).toThrow('Duplicate');
});

test('does not turn an interrupted shard, a cache hit or missing data into a successful sample', () => {
  const shard = {
    index: 2,
    tasks: [
      { interrupted: true },
      { cache: 'HIT' },
      { cache: 'MISS', passed: false, milliseconds: 87 },
    ],
  };
  const result = shardMetrics([shard]);
  expect(result.uncachedTaskMs).toEqual({ samples: 1, p50: 87, p95: 87 });
  expect(result.uncachedTaskSuccess.rate).toBe(0);
  expect(result.cached).toBe(1);
  expect(result.interrupted).toBe(1);
  expect(() => shardMetrics([shard, shard])).toThrow('Duplicate');
  expect(shardMetrics([]).uncachedTaskSuccess.rate).toBeNull();
});

test('counts failed gates independently of missing and interrupted checks', () => {
  const suites = [
    { name: 'Security', tasks: 1, failed: [{ reason: 'failed' }] },
    {
      name: 'Unit tests',
      tasks: 3,
      failed: [{ reason: 'missing' }, { reason: 'interrupted' }],
    },
  ];
  const verdict = { suites, passed: false, failures: 3 };
  expect(verificationMetrics(verdict)).toEqual({
    passed: false,
    tasks: 4,
    failed: 1,
    missing: 1,
    interrupted: 1,
    securityGateFailures: 1,
  });
  expect(() => verificationMetrics({ ...verdict, passed: true })).toThrow(
    'Invalid'
  );
  expect(() => verificationMetrics({ ...verdict, failures: 0 })).toThrow(
    'Inconsistent'
  );
});

test('keeps manual and cancelled release workflows separate from actual production promotions', () => {
  const workflows = [
    {
      workflow: 'Release',
      runs: 5,
      conclusions: { success: 2, failure: 1, timed_out: 1, cancelled: 1 },
      wallClock: { count: 4, p50: 15, p95: 32 },
      passingWallClock: { count: 2, p50: 10, p95: 28 },
    },
  ];
  const history = {
    from: '2026-12-01',
    to: '2026-12-02',
    workflows,
    prValidationSeconds: { count: 6, p50: 80, p95: 210 },
  };
  const metrics = ciHistoryMetrics({ skippedRuns: 1, history });
  expect(metrics.pullRequestVerdictSeconds).toEqual({
    samples: 6,
    p50: 80,
    p95: 210,
  });
  expect(metrics.workflows).toEqual([
    {
      workflow: 'Release',
      excluded: 1,
      completedSuccess: { matched: 2, total: 4, rate: 0.5 },
      wallSeconds: { samples: 4, p50: 15, p95: 32 },
      passingWallSeconds: { samples: 2, p50: 10, p95: 28 },
    },
  ]);
});

test('tracks unresolved and rolled-back production incidents with a fixed observation window', () => {
  const row = {
    id: 'release',
    committedAtMs: 30,
    promotedAtMs: 50,
    failed: true,
    failedAtMs: 75,
    recoveredAtMs: 100,
    automated: true,
    rework: false,
    rollbackSucceeded: true,
  };
  const source = {
    fromMs: 0,
    toMs: 86_400_000,
    deployments: [
      row,
      {
        ...row,
        id: 'next',
        recoveredAtMs: undefined,
        rollbackSucceeded: false,
        rework: true,
      },
    ],
  };
  const report = deploymentMetrics(source);
  expect(report.promotionsPerDay).toBe(2);
  expect(report.changeLeadMs.p95).toBe(20);
  expect(report.changeFailure.rate).toBe(1);
  expect(report.automatedDeploymentSuccess.rate).toBe(0);
  expect(report.rework.rate).toBe(0.5);
  expect(report.unrecovered).toBe(1);
  expect(report.recoveryMs).toEqual({ samples: 1, p50: 25, p95: 25 });
  expect(report.rollbackSuccess.rate).toBe(0.5);
  expect(() => deploymentMetrics({ ...source, toMs: 50 })).toThrow('outside');
  expect(() =>
    deploymentMetrics({
      ...source,
      deployments: [{ ...row, recoveredAtMs: 74 }],
    })
  ).toThrow('nonnegative');
});

test('rates use only verified tasks with metered input and output', () => {
  const task = { id: 'one', completed: true, verified: true };
  expect(agentMetrics([task]).verifiedTasksPerToken).toBeNull();
  const report = agentMetrics([
    task,
    { ...task, id: 'two', inputTokens: 400, outputTokens: 100 },
    {
      id: 'three',
      completed: false,
      verified: false,
      inputTokens: 300,
      outputTokens: 200,
    },
  ]);
  expect(report.completion.rate).toBe(2 / 3);
  expect(report.verifiedTasksPerToken).toBe(1 / 1000);
  expect(() => agentMetrics([task, task])).toThrow('Duplicate');
  expect(() => agentMetrics([{ ...task, completed: false }])).toThrow(
    'without task completion'
  );
});

test('collects only recognized local files and emits no task names, hashes or malformed evidence', () => {
  const root = mkdtempSync(join(tmpdir(), 'factory-observations-'));
  try {
    const dir = join(root, '.turbo/runs');
    mkdirSync(dir, { recursive: true });
    const absent = collectFactoryMetrics(root);
    expect(absent.deployments).toBeNull();
    expect(absent.coverage).toBeNull();
    expect(absent.turbo.wallMs.p95).toBeNull();
    expect(metricsMarkdown(absent)).toContain('Unavailable');
    expect(metricsMarkdown(absent)).toContain(
      'incomplete execution | Unavailable'
    );
    expect(metricsMarkdown(absent)).toContain(
      'absent critical cases | Unavailable'
    );
    writeFileSync(join(dir, '1.json'), JSON.stringify(run(0, 1)));
    writeFileSync(join(dir, '1.log'), 'not JSON');
    const report = collectFactoryMetrics(root);
    expect(report.turbo.completedRuns.rate).toBe(0);
    expect(JSON.stringify(report)).not.toContain('secret');
    expect(metricsMarkdown(report)).not.toContain('original');
    writeFileSync(join(dir, '1.json'), 'not JSON');
    expect(() => collectFactoryMetrics(root)).toThrow('Unreadable');
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

test('reports absent branch instrumentation separately from zero coverage', () => {
  const meta = { ranPackages: 2, failed: [] };
  const totals = {
    linesHit: 3,
    linesFound: 4,
    functionsHit: 0,
    functionsFound: 1,
    branchesHit: 0,
    branchesFound: 0,
    filesReached: 1,
    filesTotal: 2,
  };
  const report = coverageMetrics({ meta, totals });
  expect(report.requiredMutationTests).toBeNull();
  expect(report.failedRequirements).toBeNull();
  expect(
    coverageMetrics({ meta, totals, violations: ['Regressed'] })
      .failedRequirements
  ).toBe(1);
  expect(
    coverageMetrics({ meta, totals, violations: [] }).failedRequirements
  ).toBe(0);
  expect(report.branches.rate).toBeNull();
  expect(report.lines.rate).toBe(0.75);
  expect(report.functions.rate).toBe(0);
  expect(() =>
    coverageMetrics({ meta, totals: { ...totals, linesHit: 5 } })
  ).toThrow('Inconsistent');
});

test('counts distinct mutant outcomes independently from JUnit cases', () => {
  const meta = { ranPackages: 2, failed: [] };
  const totals = {
    linesHit: 1,
    linesFound: 2,
    functionsHit: 1,
    functionsFound: 2,
    branchesHit: 0,
    branchesFound: 0,
    filesReached: 2,
    filesTotal: 2,
  };
  const mutants = { killed: 5, total: 6, campaigns: { a: 3, b: 2 } };
  expect(coverageMetrics({ meta, totals, mutants }).mutants).toEqual({
    matched: 5,
    total: 6,
    rate: 5 / 6,
  });
  for (const change of [
    { killed: 6 },
    { campaigns: {} },
    { total: 4 },
    { campaigns: { a: 5, b: -1 } },
  ])
    expect(() =>
      coverageMetrics({ meta, totals, mutants: { ...mutants, ...change } })
    ).toThrow();
});

test('weights coverage by measured statements and branches instead of averaging package percentages', () => {
  const meta = { ranPackages: 2, failed: [] };
  const totals = {
    linesHit: 1,
    linesFound: 2,
    functionsHit: 1,
    functionsFound: 2,
    branchesHit: 0,
    branchesFound: 0,
    filesReached: 2,
    filesTotal: 2,
  };
  const small = { statements: [1, 1], branches: [0, 1], changed: [0, 0] };
  const large = { statements: [69, 99], branches: [17, 19], changed: [19, 20] };
  const execution = { small, large };
  expect(() => coverageMetrics({ meta, totals, execution: { small } })).toThrow(
    'Incomplete package'
  );
  const report = coverageMetrics({
    meta,
    totals,
    execution,
    mutationTests: { passed: 5, total: 6 },
  });
  expect(report.requiredMutationTests).toEqual({
    matched: 5,
    total: 6,
    rate: 5 / 6,
  });
  expect(() =>
    coverageMetrics({ meta, totals, mutationTests: { passed: 6, total: 5 } })
  ).toThrow('Inconsistent');
  expect(report.execution?.statements).toEqual({
    matched: 70,
    total: 100,
    rate: 0.7,
  });
  expect(report.execution?.branches).toEqual({
    matched: 17,
    total: 20,
    rate: 0.85,
  });
  expect(report.execution?.changedStatements).toEqual({
    matched: 19,
    total: 20,
    rate: 0.95,
  });
  expect(() =>
    coverageMetrics({
      meta,
      totals,
      execution: { small: { ...small, changed: [1, 0] }, large },
    })
  ).toThrow('Inconsistent');
});

test('reads combined coverage, verdict and shard artifacts and omits untrusted text from the report', () => {
  const root = mkdtempSync(join(tmpdir(), 'factory-verification-'));
  try {
    const cache = join(root, '.cache');
    const results = join(cache, 'verify-ci/results');
    mkdirSync(results, { recursive: true });
    mkdirSync(join(cache, 'coverage'));
    const task = {
      taskId: 'untrusted',
      cache: 'MISS',
      milliseconds: 553,
      passed: false,
      exitCode: 1,
    };
    const verdict = {
      passed: false,
      failures: 1,
      suites: [
        { name: 'Security', tasks: 1, failed: [{ ...task, reason: 'failed' }] },
      ],
    };
    const meta = { ranPackages: 1, failed: ['untrusted'], durationMs: 4321 };
    const totals = {
      linesHit: 1,
      linesFound: 2,
      functionsHit: 1,
      functionsFound: 2,
      branchesHit: 0,
      branchesFound: 0,
      filesReached: 1,
      filesTotal: 1,
    };
    const coverage = { meta, totals, mutationTests: { passed: 5, total: 6 } };
    writeFileSync(
      join(results, 'shard-12.json'),
      JSON.stringify({ index: 12, tasks: [task] })
    );
    writeFileSync(
      join(cache, 'verify-ci/verdict.json'),
      JSON.stringify(verdict)
    );
    writeFileSync(
      join(cache, 'coverage/summary.json'),
      JSON.stringify(coverage)
    );
    const report = collectFactoryMetrics(root);
    expect(report.verification?.securityGateFailures).toBe(1);
    expect(report.shardResults.uncachedTaskSuccess.rate).toBe(0);
    expect(report.coverage?.durationMs).toBe(4321);
    expect(JSON.stringify(report)).not.toContain('untrusted');
    const markdown = metricsMarkdown(report);
    expect(markdown).toContain('5 / 6');
    expect(markdown).toContain('0 / 1');
    expect(markdown).toContain('553');
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

test('model outcomes separate review from implementation and include the cost of failed attempts', () => {
  const task = {
    id: 'first',
    model: 'sample-1',
    stage: 'implementation',
    completed: true,
    verified: true,
    inputTokens: 60,
    outputTokens: 40,
  };
  const report = agentMetrics([
    task,
    { ...task, id: 'retry', verified: false },
    { ...task, id: 'review', stage: 'review' },
  ]);
  expect(report.byStageAndModel['implementation/sample-1']?.verified.rate).toBe(
    0.5
  );
  expect(
    report.byStageAndModel['implementation/sample-1']?.tokensPerVerifiedTask
  ).toBe(200);
  expect(report.byStageAndModel['review/sample-1']?.tokensPerVerifiedTask).toBe(
    100
  );
  expect(
    agentMetrics([{ ...task, verified: false }]).tokensPerVerifiedTask
  ).toBeNull();
  expect(() => agentMetrics([{ ...task, stage: 'unknown' }])).toThrow(
    'execution stage'
  );
});
