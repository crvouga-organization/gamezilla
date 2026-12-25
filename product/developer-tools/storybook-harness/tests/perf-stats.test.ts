import { expect, test } from 'bun:test';
import type { StepSample } from '../scripts/perf/measure-step';
import {
  aggregateRuns,
  budgetFor,
  evaluatePerfBudgets,
  formatComparisonTable,
  formatReportTable,
  maxOf,
  median,
  type PerfReport,
} from '../scripts/perf/stats';

function sample(overrides: Partial<StepSample> = {}): StepSample {
  return {
    id: 'space:back-chess->games',
    category: 'space-game-back',
    wallMs: 22,
    inpMs: 24,
    inputDelayMs: 4,
    processingMs: 12,
    presentationMs: 8,
    worstFrameMs: 16.7,
    worstLoafMs: 0,
    jankyFrames: 0,
    laggingFrames: 0,
    frozenFrames: 0,
    recalcStyleCount: 2,
    recalcStyleMs: 1.5,
    layoutCount: 1,
    layoutMs: 1.2,
    scriptMs: 6.4,
    taskMs: 12.0,
    domNodes: 420,
    domNodesDelta: 0,
    jsHeapMB: 28.5,
    layoutShift: 0,
    loafs: [],
    ...overrides,
  };
}

test('median and maxOf handle empty, odd, and even series with 0.1ms rounding', () => {
  expect(median([])).toBe(0);
  expect(median([42.34])).toBe(42.3);
  expect(median([30, 10, 20])).toBe(20);
  expect(median([10, 40, 20, 30])).toBe(25);
  expect(maxOf([])).toBe(0);
  expect(maxOf([12.1, 48.66, 33])).toBe(48.7);
});

test('aggregateRuns preserves step order and computes medians, totals, and worst LoAF', () => {
  const run1 = [
    sample({ id: 'step-a', inpMs: 20, worstFrameMs: 16.7, laggingFrames: 0 }),
    sample({ id: 'step-b', inpMs: 40, worstFrameMs: 33.3, laggingFrames: 1 }),
  ];
  const run2 = [
    sample({ id: 'step-a', inpMs: 30, worstFrameMs: 16.7, laggingFrames: 0 }),
    sample({
      id: 'step-b',
      inpMs: 60,
      worstFrameMs: 66.7,
      laggingFrames: 2,
      loafs: [
        {
          startTime: 100,
          duration: 66.7,
          blockingDuration: 16.7,
          renderMs: 12,
          styleAndLayoutMs: 8,
          scripts: [],
        },
      ],
    }),
  ];
  const run3 = [
    sample({ id: 'step-a', inpMs: 24, worstFrameMs: 16.7, laggingFrames: 0 }),
    sample({ id: 'step-b', inpMs: 48, worstFrameMs: 50.0, laggingFrames: 1 }),
  ];

  const aggregated = aggregateRuns([run1, run2, run3]);
  expect(aggregated.map((s) => s.id)).toEqual(['step-a', 'step-b']);
  expect(aggregated[0]?.inpMedianMs).toBe(24);
  expect(aggregated[0]?.inpMaxMs).toBe(30);
  expect(aggregated[1]?.inpMedianMs).toBe(48);
  expect(aggregated[1]?.laggingFramesTotal).toBe(4);
  expect(aggregated[1]?.worstLoaf?.duration).toBe(66.7);
});

test('1x budgets enforce stricter thresholds than 4x budgets', () => {
  expect(budgetFor('space-game-back', 1).inpMaxMs).toBeLessThan(
    budgetFor('space-game-back', 4).inpMaxMs
  );
  expect(budgetFor('space-game-open', 1).worstFrameMaxMs).toBeLessThan(
    budgetFor('space-game-open', 4).worstFrameMaxMs
  );
});

test('evaluatePerfBudgets passes fast steps and reports INP, frame, wall, and freeze violations', () => {
  const passing: PerfReport = {
    timestamp: '2026-01-01T00:00:00.000Z',
    cpuRate: 1,
    viewport: 'phone',
    dist: 'web',
    runs: 1,
    retention: [{ nodes: 0, bytes: 0 }],
    steps: aggregateRuns([[sample()]]),
  };
  expect(evaluatePerfBudgets(passing)).toEqual([]);

  const failing: PerfReport = {
    timestamp: '2026-01-01T00:00:00.000Z',
    cpuRate: 4,
    viewport: 'phone',
    dist: 'web',
    runs: 1,
    retention: [{ nodes: 0, bytes: 0 }],
    steps: aggregateRuns([
      [
        sample({
          id: 'space:back-slow',
          inpMs: 96,
          worstFrameMs: 112,
          wallMs: 160,
          frozenFrames: 1,
        }),
      ],
    ]),
  };
  const failures = evaluatePerfBudgets(failing);
  expect(failures).toHaveLength(4);
  expect(failures.join('\n')).toContain('INP median');
  expect(failures.join('\n')).toContain('worst frame median');
  expect(failures.join('\n')).toContain('wall median');
  expect(failures.join('\n')).toContain('frozen frame');
});

test('formatReportTable and formatComparisonTable render readable summaries', () => {
  const base: PerfReport = {
    timestamp: '2026-01-01T00:00:00.000Z',
    cpuRate: 4,
    viewport: 'phone',
    dist: 'web',
    runs: 1,
    retention: [{ nodes: 0, bytes: 0 }],
    steps: aggregateRuns([[sample({ inpMs: 80, worstFrameMs: 83.3 })]]),
  };
  const after: PerfReport = {
    ...base,
    steps: aggregateRuns([[sample({ inpMs: 24, worstFrameMs: 16.7 })]]),
  };
  const table = formatReportTable(after);
  expect(table).toContain('Performance Report (web, phone, 4x CPU, 1 run(s))');
  expect(table).toContain('space:back-chess->games');
  const diff = formatComparisonTable(base, after);
  expect(diff).toContain('Before vs After Comparison');
  expect(diff).toContain('80->24 (-56ms)');
  expect(diff).toContain('83.3->16.7 (-66.6ms)');
});

test('a missing sample or accumulated offline menu trees fail the budget', () => {
  const report = {
    timestamp: '2026-01-01T00:00:00.000Z',
    dist: 'web',
    cpuRate: 4,
    viewport: 'phone',
    runs: 1,
    steps: aggregateRuns([[sample()]]),
  };
  expect(evaluatePerfBudgets({ ...report, retention: [] })).toHaveLength(1);
  expect(
    evaluatePerfBudgets({
      ...report,
      retention: [{ nodes: 3100, bytes: 9000000 }],
    })
  ).toHaveLength(2);
  expect(
    evaluatePerfBudgets({
      ...report,
      retention: [{ nodes: 512, bytes: 6 * 1024 * 1024 }],
    })
  ).toEqual([]);
});
