import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { feedbackMetrics } from './factory-feedback';
import {
  feedbackCandidates,
  feedbackIssue,
  promotionTime,
} from './factory-feedback-source';
import { collectFactoryMetrics, metricsMarkdown } from './factory-metrics';

const reportId = 'a'.repeat(36);
const reporterId = 'b'.repeat(36);
const marker = `<!-- bug-report id=${reportId} reporter=${reporterId} -->`;

test('a label alone cannot establish an in-app report', () => {
  const data = {
    number: 42,
    createdAt: '2026-01-02T00:00:00Z',
    state: 'OPEN',
    labels: ['bug-report'],
  };
  expect(feedbackIssue({ ...data, body: 'manual' }, 'owner/repo')).toBeNull();
  const truncated = feedbackIssue(
    { ...data, body: marker + '\ntruncated' },
    'owner/repo'
  );
  expect(truncated?.id).toBe('42');
  expect(truncated?.reportedAtMs).toBeUndefined();
  const mismatch =
    marker + '\nBug report `aaa` from reporter `bbb` at 2026-01-01T00:00:00Z.';
  expect(
    feedbackIssue({ ...data, body: mismatch }, 'owner/repo')?.reportedAtMs
  ).toBeUndefined();
});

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
  const root = mkdtempSync(join(tmpdir(), 'factory-feedback-'));
  try {
    expect(collectFactoryMetrics(root).feedback).toBeNull();
    const dir = join(root, '.cache/factory-metrics');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'feedback.json'), JSON.stringify(feedback));
    const report = collectFactoryMetrics(root);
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

test('only a matching chronological full traffic and promotion pair counts', () => {
  const time = '2026-12-21T07:00:00.000Z';
  const smoke = time + ' Version ab-11 has 100% of traffic; smoke-checking.';
  const done =
    time + ' Promoted ' + fix + ' on app: version ab-11 (previous 00).';
  expect(promotionTime(smoke + '\n' + done, fix)).toBe(Date.parse(time));
  for (const log of [
    done,
    done + '\n' + smoke,
    smoke + '\n' + done.replace('ab-11', 'ab-12'),
    smoke + '\n' + done.replace(fix, release),
  ])
    expect(promotionTime(log, fix)).toBeNull();
});

test('extracts a client timestamp without retaining customer text or foreign PRs', () => {
  const data = {
    body:
      marker +
      '\nprivate\nBug report `' +
      reportId +
      '` from reporter `' +
      reporterId +
      '` at 2026-01-01T00:00:00Z.',
    number: 1,
    createdAt: '2026-01-01T00:00:02Z',
    state: 'CLOSED',
    timelineItems: {
      nodes: [
        {
          closer: {
            baseRefName: 'main',
            repository: { nameWithOwner: 'foreign/repo' },
            mergedAt: '2026-01-01T00:01:00Z',
          },
        },
      ],
    },
  };
  const row = feedbackIssue(data, 'my/repo');
  if (!row) throw new Error('Missing report');
  expect(row.reportedAtMs).toBe(row.createdAtMs - 2000);
  expect(row.mergedRevision).toBeUndefined();
  expect(JSON.stringify(row)).not.toContain('private');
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

test('credits delayed fixes only through unchanged first-parent paths and the first successful candidate', () => {
  const intermediate = 'c'.repeat(40);
  const latest = 'd'.repeat(40);
  const history = [
    { head_sha: latest, conclusion: 'success' },
    { head_sha: release, conclusion: 'success' },
    { head_sha: intermediate, conclusion: 'failure' },
    { head_sha: fix, conclusion: 'failure' },
  ];
  const log = (path: string) =>
    [latest, release, intermediate, fix]
      .map(
        (sha) =>
          '\0' +
          sha +
          '\0\n' +
          (sha === intermediate
            ? path
            : sha === fix
              ? 'report.ts'
              : 'other.ts') +
          '\0'
      )
      .join('');
  const candidates = (raw: string) =>
    feedbackCandidates(history, new Set([fix, release]), raw).map(
      ({ run, includedRevisions }) => [run['head_sha'], includedRevisions]
    );
  expect(candidates(log('unrelated.ts'))).toEqual([[release, [fix]]]);
  expect(candidates(log('report.ts'))).toEqual([[release, []]]);
  expect(candidates('')).toEqual([[release, []]]);
  expect(candidates(log('unrelated.ts').replace(fix, latest))).toEqual([
    [release, []],
  ]);
});

test('keeps a merged issue with a missing commit in the evidence gap', () => {
  const row = feedbackIssue(
    {
      number: 42,
      body: marker,
      state: 'CLOSED',
      createdAt: '2026-01-01T00:00:00Z',
      timelineItems: {
        nodes: [
          {
            closer: {
              baseRefName: 'main',
              repository: { nameWithOwner: 'owner/repo' },
              mergedAt: '2026-01-01T00:00:00Z',
              mergeCommit: null,
            },
          },
        ],
      },
    },
    'owner/repo'
  );
  if (!row) throw new Error('Missing report');
  const result = feedbackMetrics({
    fromMs: row.createdAtMs,
    toMs: row.createdAtMs + 1,
    issues: [row],
    releases: [],
  });
  expect(result.issueToMergeMs.p50).toBe(0);
  expect(result.mergedWithoutProductionEvidence).toBe(1);
  expect(result.mergeToProductionMs.p50).toBeNull();
  expect(result.reportToIssueMs.samples).toBe(0);
});

test('limits job lookups and excludes duplicate deployment attempts', () => {
  const runs = Array.from({ length: 12 }, (_, index) => ({
    head_sha: index.toString(16).repeat(40),
    conclusion: 'success',
  }));
  const revisions = new Set(runs.map((run) => run.head_sha));
  const duplicate = { head_sha: fix, conclusion: 'failure' };
  const selected = feedbackCandidates(
    [duplicate, ...runs.reverse()],
    revisions,
    ''
  );
  expect(selected).toHaveLength(8);
  expect(selected.map((item) => item.run['head_sha'])).not.toContain(fix);
});
