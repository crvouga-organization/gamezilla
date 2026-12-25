import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { collectFactoryMetrics, metricsMarkdown } from './factory-metrics';
import { mergeMetrics, qualityMetrics } from './factory-outcomes';

const period = { fromMs: 100, toMs: 300 };
const revision = 'd'.repeat(40);
const attempt = {
  id: 'private-integration',
  revision,
  startedAtMs: 110,
  automated: true,
};
const merged = {
  ...attempt,
  eligibleAtMs: 128,
  verifiedRevision: revision,
  mergedRevision: revision,
  endedAtMs: 135,
  outcome: 'merged',
};
const merges = {
  ...period,
  attempts: [
    merged,
    { ...attempt, id: 'two', outcome: 'failed', endedAtMs: 121 },
    { ...attempt, id: 'three', outcome: 'cancelled', endedAtMs: 121 },
    { ...attempt, id: 'four', outcome: 'rejected', endedAtMs: 131 },
    { ...attempt, id: 'five', outcome: 'pending' },
    {
      ...attempt,
      id: 'six',
      outcome: 'failed',
      endedAtMs: 123,
      automated: false,
    },
  ],
};
const counts = { critical: 0, high: 1, medium: 2, low: 3 };
const defect = {
  id: 'private-defect',
  detectedAtMs: 123,
  regression: true,
  performance: true,
};
const quality = {
  ...period,
  escapedDefects: [defect, { ...defect, id: 'defect-two', regression: false }],
  probes: { expected: 30, measured: 20, healthy: 19 },
  securityFindings: counts,
  dependencyFindings: counts,
  architectureViolations: 1,
};

test('only verified integrations contribute eligibility time and resolved automated attempts determine success', () => {
  const metrics = mergeMetrics(merges);
  expect(metrics.timeToEligibilityMs).toEqual({ samples: 1, p50: 18, p95: 18 });
  expect(metrics.automatedMergeSuccess).toEqual({
    matched: 1,
    total: 3,
    rate: 1 / 3,
  });
  expect(metrics).toMatchObject({
    attempts: 6,
    pending: 1,
    cancelled: 1,
    rejected: 1,
    failed: 1,
  });
  const empty = mergeMetrics({ ...period, attempts: [] });
  expect(empty.automatedMergeSuccess.rate).toBeNull();
  expect(empty.timeToEligibilityMs.p95).toBeNull();
});

test('missing, stale and contradictory integration evidence fails reporting', () => {
  for (const patch of [
    { outcome: 'pending' },
    { outcome: 'ignored' },
    { eligibleAtMs: 109 },
    { eligibleAtMs: 136 },
    { eligibleAtMs: undefined },
    { verifiedRevision: 'a'.repeat(40) },
    { mergedRevision: 'c'.repeat(40) },
    { endedAtMs: 300 },
    { startedAtMs: 99 },
    { endedAtMs: undefined },
  ])
    expect(() =>
      mergeMetrics({ ...period, attempts: [{ ...merged, ...patch }] })
    ).toThrow();
  for (const next of [merged, { ...merged, id: 'other' }])
    expect(() =>
      mergeMetrics({ ...period, attempts: [merged, next] })
    ).toThrow();
});

test('availability and sampling completeness are distinct and defects are counted once', () => {
  const metrics = qualityMetrics(quality);
  expect(metrics.observedAvailability.rate).toBe(19 / 20);
  expect(metrics.sampleCompleteness.rate).toBe(20 / 30);
  expect(metrics.regressionsAmongEscapes.rate).toBe(0.5);
  expect(metrics.performanceRegressions).toBe(1);
  expect(metrics.securityFindings.total).toBe(6);
  const missing = qualityMetrics({
    ...quality,
    probes: { expected: 30, measured: 0, healthy: 0 },
  });
  expect(missing.observedAvailability.rate).toBeNull();
  expect(missing.sampleCompleteness.rate).toBe(0);
  for (const patch of [
    { escapedDefects: [defect, defect] },
    { escapedDefects: [{ ...defect, detectedAtMs: 300 }] },
    { probes: { expected: 10, measured: 12, healthy: 9 } },
    { probes: { expected: 20, measured: 15, healthy: 16 } },
    { securityFindings: { ...counts, critical: -1 } },
    { architectureViolations: null },
    { dependencyFindings: {} },
  ])
    expect(() => qualityMetrics({ ...quality, ...patch })).toThrow();
});

test('summaries expose aggregates without leaking issue identifiers or inventing missing observations', () => {
  const root = mkdtempSync(join(tmpdir(), 'factory-history-'));
  try {
    const dir = join(root, '.cache', 'factory-metrics');
    mkdirSync(dir, { recursive: true });
    expect(collectFactoryMetrics(root)).toMatchObject({
      quality: null,
      merges: null,
    });
    writeFileSync(join(dir, 'merges.json'), JSON.stringify(merges));
    writeFileSync(join(dir, 'quality.json'), JSON.stringify(quality));
    const result = collectFactoryMetrics(root);
    const summary = metricsMarkdown(result);
    expect(summary).toContain('19 / 20');
    expect(summary).toContain('1 / 3');
    expect(summary).toContain('Integration eligibility p95 (ms) | 18');
    expect(JSON.stringify(result) + summary).not.toContain('private-');
  } finally {
    removeTree(root);
  }
});
