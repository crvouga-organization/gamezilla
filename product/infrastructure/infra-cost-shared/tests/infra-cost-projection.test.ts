import { expect, test } from 'bun:test';
import {
  ASSUMPTION_IDS,
  COST_ASSUMPTIONS,
  MEASURED_PRODUCTION_WEEK,
  scenarioValues,
} from '../src/infra-cost-assumptions';
import {
  costLines,
  FORECAST_MAU_TIERS,
  forecastAt,
} from '../src/infra-cost-forecast';
import {
  costSensitivity,
  drawAssumption,
  projectCost,
  projectCosts,
  projectFromProduction,
  readAssumptions,
} from '../src/infra-cost-projection';

const MILLION = 1_000_000;

test('a million people cost under $650 a month to plan for, and under $800 in nine of ten draws', () => {
  const small = projectCost(100_000);
  const large = projectCost(MILLION);
  expect(small.middleUsd).toBeLessThanOrEqual(150);
  expect(large.middleUsd).toBeLessThanOrEqual(650);
  expect(large.likelyHighUsd).toBeLessThanOrEqual(800);
});

test('every range is ordered, repeatable, and holds the plan inside it', () => {
  const ranges = projectCosts();
  expect(ranges.map((range) => range.mau)).toEqual([...FORECAST_MAU_TIERS]);
  expect(projectCosts()).toEqual(ranges);
  for (const range of ranges) {
    expect(range.bestUsd).toBeLessThanOrEqual(range.likelyLowUsd);
    expect(range.likelyLowUsd).toBeLessThanOrEqual(range.middleUsd);
    expect(range.middleUsd).toBeLessThanOrEqual(range.likelyHighUsd);
    expect(range.likelyHighUsd).toBeLessThanOrEqual(range.worstUsd);
  }
});

test('the lines of the bill add up to its total', () => {
  for (const scenario of ['low', 'expected', 'high'] as const) {
    const row = forecastAt(MILLION, scenarioValues(scenario));
    const sum = costLines(row.breakdown).reduce((all, l) => all + l.usd, 0);
    expect(sum).toBeCloseTo(row.totalMonthlyUsd, 6);
  }
});

test('with almost nobody new, the forecast is the bill production has today', () => {
  const today = forecastAt(1);
  expect(today.fixedCostUsd).toBe(10);
  expect(today.variableOverageUsd).toBeGreaterThan(0.3);
  expect(today.variableOverageUsd).toBeLessThan(0.45);
});

test('every assumption names its source and its high end never costs less', () => {
  for (const id of ASSUMPTION_IDS) {
    const { low, expected, high, source } = COST_ASSUMPTIONS[id];
    expect(source.length).toBeGreaterThan(10);
    expect(Math.min(low, high)).toBeLessThanOrEqual(expected);
    expect(Math.max(low, high)).toBeGreaterThanOrEqual(expected);
  }
  for (const mau of FORECAST_MAU_TIERS)
    for (const line of costSensitivity(mau))
      expect(line.swingUsd).toBeGreaterThanOrEqual(0);
});

test('a draw stays in its range and meets both ends, whichever way it runs', () => {
  for (const id of ['cpuMsPerRequest', 'businessEventsPerWrite'] as const) {
    const assumption = COST_ASSUMPTIONS[id];
    expect(drawAssumption(assumption, 0)).toBeCloseTo(assumption.low, 9);
    expect(drawAssumption(assumption, 1)).toBeCloseTo(assumption.high, 9);
  }
});

test('the measured week agrees with the assumptions taken from it', () => {
  const readings = readAssumptions(MEASURED_PRODUCTION_WEEK);
  expect(readings).toHaveLength(6);
  for (const reading of readings) {
    expect(reading.withinRange).toBe(true);
    expect(reading.measured).toBeCloseTo(reading.assumption.expected, 9);
  }
  expect(projectFromProduction(MEASURED_PRODUCTION_WEEK)).toEqual(
    projectCosts()
  );
});

test('a week with slower requests moves the projection and is called out', () => {
  const slower = {
    ...MEASURED_PRODUCTION_WEEK,
    workerCpuMs: MEASURED_PRODUCTION_WEEK.workerCpuMs * 3,
  };
  const outside = readAssumptions(slower).filter((r) => !r.withinRange);
  expect(outside.map((reading) => reading.id)).toEqual(['cpuMsPerRequest']);
  const at = (ranges: ReturnType<typeof projectCosts>) =>
    ranges.find((range) => range.mau === MILLION)?.middleUsd ?? 0;
  expect(at(projectFromProduction(slower))).toBeGreaterThan(at(projectCosts()));
});

test('a week without traffic gives no readings instead of made-up ones', () => {
  const silent = {
    ...MEASURED_PRODUCTION_WEEK,
    workerRequests: 0,
    r2ClassAOps: 0,
  };
  expect(readAssumptions(silent)).toEqual([]);
});
