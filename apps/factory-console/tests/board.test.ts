import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import type { Issue, Overview, Pull, Run } from '../src/api';
import {
  bucketRuns,
  classifyRun,
  extractIssueMeta,
  factoryHealthState,
  filterPulls,
  filterRuns,
  formatDuration,
  formatRelativeTime,
  formatUtcTimestamp,
  isArmed,
  isFactoryPull,
  isRunActive,
  matches,
  normalizeLabels,
  parseRunTitle,
  sortedQueue,
  sweepMetrics,
  variableOf,
} from '../src/board';

function expectEqual(actual: unknown, expected: unknown, label: string): void {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(
      `${label}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`
    );
  }
}

function expectTrue(value: boolean, label: string): void {
  if (!value) throw new Error(`Expected true: ${label}`);
}

const makeRun = (patch: Partial<Run>): Run => ({
  databaseId: 1,
  displayTitle: 'Software Factory · schedule',
  status: 'completed',
  conclusion: 'success',
  createdAt: '2026-12-31T04:00:00Z',
  updatedAt: '2026-12-31T04:05:28Z',
  url: 'https://example.invalid/run/1',
  event: 'schedule',
  ...patch,
});

const makePull = (patch: Partial<Pull>): Pull => ({
  number: 100,
  title: 'fix: sample pull',
  url: 'https://example.invalid/pull/100',
  headRefName: 'factory/issue-100',
  createdAt: '2026-12-31T04:00:00Z',
  autoMergeRequest: null,
  ...patch,
});

test('bucketRuns separates queued, pending, running, success, failure and other', () => {
  const buckets = bucketRuns([
    makeRun({ databaseId: 1, status: 'queued', conclusion: null }),
    makeRun({ databaseId: 2, status: 'pending', conclusion: '' }),
    makeRun({ databaseId: 3, status: 'in_progress', conclusion: null }),
    makeRun({ databaseId: 4, status: 'completed', conclusion: 'success' }),
    makeRun({ databaseId: 5, status: 'completed', conclusion: 'failure' }),
    makeRun({ databaseId: 6, status: 'completed', conclusion: 'skipped' }),
  ]);
  expectEqual(
    buckets.waiting.map((r) => r.databaseId),
    [1, 2],
    'waiting'
  );
  expectEqual(
    buckets.running.map((r) => r.databaseId),
    [3],
    'running'
  );
  expectEqual(
    buckets.success.map((r) => r.databaseId),
    [4],
    'success'
  );
  expectEqual(
    buckets.failed.map((r) => r.databaseId),
    [5],
    'failed'
  );
  expectEqual(
    buckets.other.map((r) => r.databaseId),
    [6],
    'other'
  );
  expectEqual(
    classifyRun(makeRun({ status: 'waiting', conclusion: '' })),
    'waiting',
    'classify waiting'
  );
  expectTrue(
    isRunActive(makeRun({ status: 'pending', conclusion: '' })),
    'pending active'
  );
  expectTrue(
    !isRunActive(makeRun({ status: 'completed', conclusion: 'success' })),
    'completed inactive'
  );
});

test('matches is case-insensitive and empty query matches everything', () => {
  expectTrue(matches('', 'anything'), 'empty query');
  expectTrue(matches('CHESS', 'fix chess', undefined), 'substring');
  expectTrue(!matches('pong', 'fix chess'), 'no match');
  expectTrue(matches('#4384', '#4384', 'fix auth'), 'number match');
});

test('isArmed and isFactoryPull classify pull requests', () => {
  expectTrue(
    isArmed(makePull({ autoMergeRequest: { enabledAt: 't' } })),
    'armed'
  );
  expectTrue(!isArmed(makePull({ autoMergeRequest: null })), 'unarmed');
  expectTrue(
    isFactoryPull(makePull({ headRefName: 'factory/issue-4361' })),
    'factory'
  );
  expectTrue(!isFactoryPull(makePull({ headRefName: 't3/fix-x' })), 'human');
});

test('filterPulls and filterRuns apply status, origin, and text filters', () => {
  const pulls = [
    makePull({
      number: 1,
      headRefName: 'factory/a',
      autoMergeRequest: { enabledAt: 't' },
    }),
    makePull({
      number: 2,
      headRefName: 't3/b',
      autoMergeRequest: null,
      title: 'auth fix',
    }),
  ];
  expectEqual(
    filterPulls(pulls, 'armed', '').map((p) => p.number),
    [1],
    'armed filter'
  );
  expectEqual(
    filterPulls(pulls, 'human', 'auth').map((p) => p.number),
    [2],
    'human + query'
  );

  const runs = [
    makeRun({
      databaseId: 10,
      status: 'in_progress',
      conclusion: '',
      displayTitle: 'Release · push',
    }),
    makeRun({
      databaseId: 11,
      status: 'completed',
      conclusion: 'failure',
      displayTitle: 'Verify PR · pr #42',
    }),
  ];
  expectEqual(
    filterRuns(runs, 'active', '').map((r) => r.databaseId),
    [10],
    'active runs'
  );
  expectEqual(
    filterRuns(runs, 'failed', '#42').map((r) => r.databaseId),
    [11],
    'failed query'
  );
});

test('normalizeLabels and extractIssueMeta handle both string and object labels', () => {
  const issue: Issue = {
    number: 4243,
    title: 'matches/pairs invariant failure',
    url: 'https://example.invalid/issues/4243',
    createdAt: '2026-12-30T09:39:14Z',
    labels: [
      { name: 'priority:p1', color: 'fbca04' },
      'domain:resources',
      { name: 'source:exploratory-testing' },
      'finding:unconfirmed',
    ],
  };
  expectEqual(
    normalizeLabels(issue.labels),
    [
      'priority:p1',
      'domain:resources',
      'source:exploratory-testing',
      'finding:unconfirmed',
    ],
    'normalized labels'
  );
  const meta = extractIssueMeta(issue);
  expectEqual(meta.priority, 'P1', 'priority');
  expectEqual(meta.domain, 'resources', 'domain');
  expectEqual(meta.source, 'exploratory-testing', 'source');
  expectEqual(meta.finding, 'unconfirmed', 'finding');
});

test('parseRunTitle, sweepMetrics, and factoryHealthState', () => {
  expectEqual(
    parseRunTitle('Verify PR · pr #4390'),
    { workflow: 'Verify PR', subject: 'pr #4390' },
    'parsed run title'
  );
  expectEqual(
    parseRunTitle('Standalone Run'),
    { workflow: 'Standalone Run' },
    'unsplit run title'
  );

  const metrics = sweepMetrics([
    makeRun({ status: 'waiting', conclusion: '' }),
    makeRun({ status: 'completed', conclusion: 'success' }),
    makeRun({ status: 'completed', conclusion: 'success' }),
    makeRun({ status: 'completed', conclusion: 'failure' }),
  ]);
  expectEqual(
    metrics,
    { passed: 2, failed: 1, completed: 3, active: 1, passRate: 67 },
    'sweep metrics'
  );

  const base: Overview = {
    repo: 'org/repo',
    fetchedAt: '2026-12-31T04:00:00Z',
    stale: false,
    errors: {},
    status: { paused: false, pauseIssues: [], armed: [] },
    variables: [{ name: 'FACTORY_ENABLED', value: 'true' }],
    factoryRuns: [makeRun({ status: 'completed', conclusion: 'success' })],
  };
  expectEqual(factoryHealthState(undefined), 'loading', 'loading');
  expectEqual(factoryHealthState(base), 'operational', 'operational');
  expectEqual(
    factoryHealthState({
      ...base,
      factoryRuns: [makeRun({ status: 'waiting', conclusion: '' })],
    }),
    'active',
    'active'
  );
  expectEqual(
    factoryHealthState({
      ...base,
      variables: [{ name: 'FACTORY_ENABLED', value: 'false' }],
    }),
    'disabled',
    'disabled'
  );
  expectEqual(
    factoryHealthState({
      ...base,
      status: { paused: true, pauseIssues: [], armed: [] },
    }),
    'paused',
    'paused'
  );
});

test('variableOf, sortedQueue, and time formatters', () => {
  expectEqual(
    variableOf(
      { variables: [{ name: 'FACTORY_ENABLED', value: 'true' }] },
      'FACTORY_ENABLED'
    ),
    'true',
    'variable'
  );
  expectEqual(
    sortedQueue([
      { number: 3, title: 'c', url: 'u', createdAt: 't' },
      { number: 1, title: 'a', url: 'u', createdAt: 't' },
    ]).map((i) => i.number),
    [1, 3],
    'sorted'
  );

  const now = Date.parse('2026-12-31T04:10:00Z');
  expectEqual(
    formatRelativeTime('2026-12-31T04:09:40Z', now),
    'just now',
    'just now'
  );
  expectEqual(
    formatRelativeTime('2026-12-31T04:05:00Z', now),
    '5m ago',
    'minutes ago'
  );
  expectEqual(
    formatDuration('2026-12-31T04:00:00Z', '2026-12-31T04:05:28Z', now),
    '5m 28s',
    'duration'
  );
  expectEqual(
    formatUtcTimestamp('2026-12-31T04:01:46Z'),
    'Dec 31, 04:01 UTC',
    'utc timestamp'
  );
});
