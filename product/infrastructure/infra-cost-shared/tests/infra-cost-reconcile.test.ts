import { expect, test } from 'bun:test';
import {
  ACTION_IDS,
  type ActionCounts,
  type ActionId,
} from '../src/infra-cost-actions';
import { scenarioValues } from '../src/infra-cost-assumptions';
import { forecastAt } from '../src/infra-cost-forecast';
import { METER_CATALOG, NO_USAGE } from '../src/infra-cost-model';
import {
  forecastFromActionCounts,
  type MeteredReadings,
  monthlyUsageFromReadings,
  reconcileForecast,
  scaleActionCountsToMonthly,
} from '../src/infra-cost-reconcile';

const BYTES_PER_GB = 1_000_000_000;

function lichessMonthlyCounts(mau: number): ActionCounts {
  const values = scenarioValues('expected');
  const puzzleVisits = values.puzzles / 5;
  const openAfterFriend = Math.min(values.opens, values.friendGames);
  const afterFriendLeft = values.opens - openAfterFriend;
  const openAfterPlay = Math.min(afterFriendLeft, values.onlineMatches);
  const afterPlayLeft = afterFriendLeft - openAfterPlay;
  const openAfterPuzzles = Math.min(afterPlayLeft, puzzleVisits);
  const afterPuzzlesLeft = afterPlayLeft - openAfterPuzzles;
  const openAfterGame = Math.min(afterPuzzlesLeft, values.botGames);
  const openAgain = afterPuzzlesLeft - openAfterGame;
  return {
    firstVisit: mau * values.firstVisits,
    signIn: mau * values.signIns,
    openAfterFriend: mau * openAfterFriend,
    openAfterPlay: mau * openAfterPlay,
    openAfterPuzzles: mau * openAfterPuzzles,
    openAfterGame: mau * openAfterGame,
    openAgain: mau * openAgain,
    openSpace: mau * values.spaces,
    stopSpace: mau * values.spaces,
    botGame: mau * values.botGames,
    puzzleFeed: mau * puzzleVisits,
    puzzle: mau * values.puzzles,
    onlineMatch: mau * values.onlineMatches,
    joinFriend: (mau * values.friendGames) / 2,
    friendGame: mau * values.friendGames,
  };
}

function readingsFromForecast(mau: number, days: number): MeteredReadings {
  const row = forecastAt(mau);
  const usage = METER_CATALOG.usageFromBill(row.bill);
  const factor = days / 30;
  return {
    days,
    cloudflare: {
      workerRequests: usage.workerRequests * factor,
      workerCpuMs: usage.workerCpuMs * factor,
      objectRequests: usage.objectRequests * factor,
      objectGbSeconds: usage.objectGbSeconds * factor,
      objectRowsRead: usage.objectRowsRead * factor,
      objectRowsWritten: usage.objectRowsWritten * factor,
      objectStoredBytes: usage.objectStoredGb * BYTES_PER_GB,
      r2ClassAOps: usage.fileWrites * factor,
      r2ClassBOps: usage.fileReads * factor,
      r2StoredBytes: usage.filesStoredGb * BYTES_PER_GB,
      logGb: usage.logGb * factor,
    },
    planetscale: {
      tier: row.database.tier,
      storedBytes: usage.databaseStoredGb * BYTES_PER_GB,
      sentBytes: usage.databaseSentGb * BYTES_PER_GB * factor,
    },
  };
}

test('forecastFromActionCounts matches forecastAt when counts match assumptions', () => {
  const mau = 4_000_000;
  const expectedRow = forecastAt(mau);
  const fromCounts = forecastFromActionCounts({
    mau,
    counts: lichessMonthlyCounts(mau),
  });
  expect(fromCounts.database.tier).toBe(expectedRow.database.tier);
  expect(fromCounts.bill.totalUsd).toBeCloseTo(expectedRow.bill.totalUsd, 6);
  expect(METER_CATALOG.usageFromBill(fromCounts.bill)).toEqual(
    METER_CATALOG.usageFromBill(expectedRow.bill)
  );
});

test('reconcileForecast reports zero error when metered usage matches forecast', () => {
  const mau = 1_000_000;
  const result = reconcileForecast({
    mau,
    actionCounts: lichessMonthlyCounts(mau),
    readings: readingsFromForecast(mau, 30),
  });
  expect(result.meters).toHaveLength(METER_CATALOG.ids.length);
  expect(result.outOfRangeMeters).toEqual([]);
  expect(result.withinRange).toBe(true);
  expect(result.totalUsdError).toBeCloseTo(0, 6);
  expect(result.totalRelativeError).toBeCloseTo(0, 9);
  for (const meter of result.meters) {
    expect(meter.predictedLow).toBeLessThanOrEqual(meter.predictedExpected);
    expect(meter.predictedExpected).toBeLessThanOrEqual(meter.predictedHigh);
    expect(meter.error).toBeCloseTo(0, 6);
    expect(meter.usdError).toBeCloseTo(0, 6);
    expect(meter.withinRange).toBe(true);
    if (meter.predictedExpected === 0) {
      expect(meter.relativeError).toBeNull();
    } else {
      expect(meter.relativeError).toBeCloseTo(0, 9);
    }
  }
});

test('reconcileForecast scales 7-day readings and action counts to 30 days and flags outliers', () => {
  const mau = 100_000;
  const monthlyCounts = lichessMonthlyCounts(mau);
  const weekCounts: Partial<Record<ActionId, number>> = {};
  for (const id of ACTION_IDS) {
    const value = monthlyCounts[id];
    if (value !== undefined) weekCounts[id] = value * (7 / 30);
  }
  const weekReadings = readingsFromForecast(mau, 7);
  const inflated: MeteredReadings = {
    days: 7,
    cloudflare: {
      ...weekReadings.cloudflare,
      workerRequests: weekReadings.cloudflare.workerRequests * 4,
      objectRowsWritten: weekReadings.cloudflare.objectRowsWritten * 15,
    },
    planetscale: {
      ...weekReadings.planetscale,
      sentBytes: weekReadings.planetscale.sentBytes * 8,
    },
  };
  const result = reconcileForecast({
    mau,
    actionCounts: weekCounts,
    readings: inflated,
  });
  expect(result.outOfRangeMeters).toContain('workerRequests');
  expect(result.outOfRangeMeters).toContain('objectRowsWritten');
  expect(result.outOfRangeMeters).toContain('databaseSentGb');
  expect(result.withinRange).toBe(false);
  expect(result.totalUsdError).toBeGreaterThan(0);
  const requests = result.meters.find((m) => m.id === 'workerRequests');
  expect(requests?.relativeError).toBeCloseTo(3, 6);
  expect(requests?.usdError).toBeGreaterThan(0);
});

test('reconcileForecast supports optional logGb and excluding own load', () => {
  const mau = 10_000;
  const readings = readingsFromForecast(mau, 30);
  const { logGb: _ignored, ...withoutLog } = readings.cloudflare;
  const usage = monthlyUsageFromReadings({
    ...readings,
    cloudflare: withoutLog,
  });
  expect(usage.logGb).toBe(0);
  const withoutOwn = reconcileForecast({
    mau,
    actionCounts: { onlineMatch: 1_000, puzzle: 500 },
    readings: { ...readings, cloudflare: withoutLog },
    includeOwnLoad: false,
  });
  expect(withoutOwn.predictedExpectedUsd).toBeGreaterThan(0);
  expect(withoutOwn.predictedLowUsd).toBeLessThanOrEqual(
    withoutOwn.predictedExpectedUsd
  );
  expect(withoutOwn.predictedExpectedUsd).toBeLessThanOrEqual(
    withoutOwn.predictedHighUsd
  );
  expect(scaleActionCountsToMonthly({ onlineMatch: 7 }, 7)).toEqual({
    onlineMatch: 30,
  });
});

test('reconcileForecast rejects invalid inputs via DbC assertions', () => {
  const readings = readingsFromForecast(100, 7);
  expect(() => monthlyUsageFromReadings({ ...readings, days: 0 })).toThrow(
    'positive days'
  );
  expect(() =>
    monthlyUsageFromReadings({
      ...readings,
      cloudflare: { ...readings.cloudflare, workerRequests: -1 },
    })
  ).toThrow('workerRequests');
  expect(() =>
    monthlyUsageFromReadings({
      ...readings,
      planetscale: { ...readings.planetscale, sentBytes: Number.NaN },
    })
  ).toThrow('planetscale.sentBytes');
  expect(() => scaleActionCountsToMonthly({ puzzle: -2 }, 7)).toThrow(
    'actionCounts.puzzle'
  );
  expect(() => scaleActionCountsToMonthly({ puzzle: 1 }, 0)).toThrow(
    'positive observed days'
  );
  expect(NO_USAGE.workerRequests).toBe(0);
});
