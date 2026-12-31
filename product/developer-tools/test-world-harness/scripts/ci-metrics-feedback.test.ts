import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { feedbackMetrics } from './ci-feedback';
import { collectCiMetrics, metricsMarkdown } from './ci-metrics';

const fix = 'a'.repeat(40);
const release = 'b'.repeat(40);
const issue = {
  id: 'private-issue',
  labels: ['bug-report'],
  createdAtMs: 10,
  reportedAtMs: 5,
  mergedAtMs: 30,
  mergedRevision: fix,
};
const production = {
  id: 'later',
  environment: 'production',
  conclusion: 'success',
  revision: release,
  validatedRevision: release,
  includedRevisions: [fix],
  validatedAtMs: 90,
};
const feedback = {
  fromMs: 0,
  toMs: 100,
  issues: [
    issue,
    { ...issue, id: 'second', createdAtMs: 20 },
    { ...issue, id: 'other', labels: ['bug'] },
    { id: 'open', createdAtMs: 12, labels: ['bug-report'] },
  ],
  releases: [production, { ...production, id: 'first', validatedAtMs: 60 }],
};

test('measures each in-app issue once through merge and first validated production delivery', () => {
  const root = mkdtempSync(join(tmpdir(), 'ci-feedback-'));
  try {
    expect(collectCiMetrics(root).feedback).toBeNull();
    const dir = join(root, '.cache/ci-metrics');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'feedback.json'), JSON.stringify(feedback));
    const report = collectCiMetrics(root);
    expect(report.feedback).toEqual({
      issues: 3,
      mergedWithoutProductionEvidence: 0,
      reportToIssueMs: { samples: 2, p50: 5, p95: 15 },
      mergeToProductionMs: { samples: 2, p50: 30, p95: 30 },
      reportToProductionMs: { samples: 2, p50: 55, p95: 55 },
      issueToMergeMs: { samples: 2, p50: 10, p95: 20 },
      issueToProductionMs: { samples: 2, p50: 40, p95: 50 },
    });
    expect(metricsMarkdown(report)).toContain(
      'issue to production p95 (ms) | 50'
    );
    expect(metricsMarkdown(report)).toContain('issue to merge p50 (ms) | 10');
    expect(JSON.stringify(report)).not.toContain('private-issue');
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

test('keeps merge timing independent of failed, skipped, unvalidated or unrelated releases', () => {
  for (const change of [
    { conclusion: 'failure' },
    { conclusion: 'skipped' },
    { environment: 'staging' },
    { validatedRevision: undefined },
    { validatedRevision: fix },
    { includedRevisions: [] },
  ]) {
    const result = feedbackMetrics({
      ...feedback,
      releases: [{ ...production, ...change }],
    });
    expect(result.issueToProductionMs).toEqual({
      samples: 0,
      p50: null,
      p95: null,
    });
    expect(result.issueToMergeMs.samples).toBe(2);
    expect(result.mergedWithoutProductionEvidence).toBe(2);
    expect(result.mergeToProductionMs.samples).toBe(0);
  }
});

test('rejects duplicate issues, reversed chronology and out-of-window validation', () => {
  expect(() =>
    feedbackMetrics({ ...feedback, issues: [issue, issue] })
  ).toThrow('Duplicate');
  expect(() =>
    feedbackMetrics({ ...feedback, issues: [{ ...issue, mergedAtMs: 9 }] })
  ).toThrow();
  for (const validatedAtMs of [29, 100]) {
    expect(() =>
      feedbackMetrics({
        ...feedback,
        releases: [{ ...production, validatedAtMs }],
      })
    ).toThrow();
  }
});

test('counts intake before merge and keeps missing release evidence visible', () => {
  const pending = {
    id: 'open',
    labels: issue.labels,
    reportedAtMs: 1,
    createdAtMs: 11,
  };
  const result = feedbackMetrics({
    ...feedback,
    issues: [pending, issue],
    releases: [],
  });
  expect(result.reportToIssueMs).toEqual({ samples: 2, p50: 5, p95: 10 });
  expect(result.mergedWithoutProductionEvidence).toBe(1);
  expect(result.reportToProductionMs.samples).toBe(0);
  expect(() =>
    feedbackMetrics({ ...feedback, issues: [{ ...pending, reportedAtMs: 12 }] })
  ).toThrow('Report timestamp');
});

test('a merged report with no known revision cannot count as a production delivery', () => {
  const result = feedbackMetrics({
    ...feedback,
    issues: [{ ...issue, mergedRevision: undefined }],
  });
  expect(result.issueToMergeMs.p50).toBe(20);
  expect(result.mergedWithoutProductionEvidence).toBe(1);
  expect(result.mergeToProductionMs.samples).toBe(0);
});
