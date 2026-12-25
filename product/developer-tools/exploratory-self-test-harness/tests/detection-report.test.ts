import { expect, test } from 'bun:test';
import type { MutantResult, PlantedDefect } from '../src/detection-report';
import {
  detectionReport,
  isWholeAndSound,
  readDetectionReport,
  unfinished,
} from '../src/detection-report';
import { detectionSummary } from '../src/detection-summary';

function result(changes: Partial<MutantResult>): MutantResult {
  return {
    id: 'purse/spends-nothing',
    kind: 'wrong rule',
    package: 'product/play/purse-shared',
    file: 'product/play/purse-shared/src/purse.ts',
    breaks: 'specs/purse.feature: spending takes money',
    outcome: 'found',
    target: 'services/purse',
    invariant: 'purse.spending-takes-money',
    failure: 'invariant',
    fingerprint: 'f'.repeat(16),
    strategy: 'random',
    steps: 2,
    scenarios: 10,
    ms: 500,
    explored: { 'services/purse': 40 },
    detail: 'have 7, expected 5',
    uneditedFailures: [],
    ...changes,
  };
}

const OTHER: PlantedDefect = {
  id: 'bank/later',
  kind: 'concurrency',
  package: 'product/play/bank-shared',
  file: 'product/play/bank-shared/src/bank.ts',
  breaks: 'specs/bank.feature: nobody pays twice',
};

const REPORT = detectionReport(
  {
    sha: 'a'.repeat(40),
    seed: 'detection',
    seconds: 20,
    startedAt: '2026-12-22T11:00:00.000Z',
    endedAt: '2026-12-22T11:05:00.000Z',
  },
  [
    result({}),
    result({ id: 'purse/slow', scenarios: 1_250, ms: 9_400 }),
    result({
      id: 'purse/hidden',
      outcome: 'survived',
      kind: 'wrong retry',
      detail: '',
    }),
    result({
      id: 'bank/unused',
      outcome: 'not reached',
      package: 'product/play/bank-shared',
      explored: {},
    }),
    result({
      id: 'purse/no-start',
      outcome: 'refused at start',
      explored: {},
      detail: 'error: a purse never starts empty',
    }),
    unfinished(OTHER, 'not played'),
  ],
  {
    others: [{ ...OTHER, id: 'bank/elsewhere' }],
    uncovered: {
      'platform/db/lost-shared/src/lost.ts': ['lost/one', 'lost/two'],
    },
    problems: ['purse/gone: the text it replaces occurs 0 times'],
  }
);

test('totals count every outcome by kind of defect and by package', () => {
  expect(REPORT.all).toEqual({
    name: 'all',
    mutants: 6,
    outcomes: {
      found: 2,
      survived: 1,
      'not reached': 1,
      unrelated: 0,
      stalled: 0,
      'refused at start': 1,
      unfinished: 1,
    },
  });
  expect(
    REPORT.kinds.map(({ name, mutants, outcomes }) => [
      name,
      mutants,
      outcomes.found,
    ])
  ).toEqual([
    ['concurrency', 1, 0],
    ['wrong retry', 1, 0],
    ['wrong rule', 4, 2],
  ]);
  expect(REPORT.packages.map(({ name, mutants }) => [name, mutants])).toEqual([
    ['product/play/bank-shared', 2],
    ['product/play/purse-shared', 4],
  ]);
});

test('a saved report reads back as it was written', () => {
  expect(readDetectionReport(JSON.parse(JSON.stringify(REPORT)))).toEqual(
    REPORT
  );
  expect(() => readDetectionReport({ ...REPORT, version: 2 })).toThrow();
});

test('a report from before failures of unedited modules were noted can still be read', () => {
  const earlier = {
    ...REPORT,
    results: REPORT.results.map(({ uneditedFailures: _none, ...rest }) => rest),
  };
  expect(readDetectionReport(earlier)).toEqual(REPORT);
});

test('a failure that needs no planted defect is named once and makes the run unsound', () => {
  const failure = {
    target: 'services/purse',
    invariant: 'purse.never-owes',
    failure: 'invariant',
    fingerprint: 'e'.repeat(16),
    message: 'the purse holds -3',
  };
  const { all, others, uncovered, ...run } = REPORT;
  const report = detectionReport(
    run,
    [
      result({ uneditedFailures: [failure] }),
      result({
        id: 'purse/hidden',
        outcome: 'survived',
        uneditedFailures: [failure],
      }),
      result({ id: 'purse/clear' }),
    ],
    { others: [], uncovered: {}, problems: [] }
  );
  expect(isWholeAndSound(report)).toBe(false);
  expect(
    detectionSummary(report)
      .split('\n')
      .filter((line) => line.includes('purse.never-owes'))
  ).toEqual([
    '- services/purse: purse.never-owes: the purse holds -3 (in the way of 2 planted defects)',
  ]);
});

test('the summary names everything that was not found or not measured, outside the rate', () => {
  const summary = detectionSummary(REPORT);
  expect(summary).toContain('Planted defects found: 2 of 4 (50%)');
  expect(summary).toContain('1,250 scenarios and 9.4 s at most');
  expect(summary).toContain('`purse/hidden` survived (wrong retry)');
  expect(summary).toContain('`bank/unused` not reached');
  expect(summary).toContain(
    '`purse/no-start`: error: a purse never starts empty'
  );
  expect(summary).toContain('`bank/later`: not played');
  expect(summary).toContain('1 planted defects belong to other shards');
  expect(summary).toContain(
    'platform/db/lost-shared/src/lost.ts: no target covers it (2 mutants)'
  );
  expect(summary).toContain('purse/gone: the text it replaces occurs 0 times');
  expect(summary).not.toContain('`purse/slow`');
});
