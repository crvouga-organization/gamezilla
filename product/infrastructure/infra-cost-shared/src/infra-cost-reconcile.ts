import { assert } from '@platform/assert-shared/singleton';
import {
  ACTION_IDS,
  type ActionCounts,
  type MeasuredSide,
  usageOf,
} from './infra-cost-actions';
import { receiptCount } from './infra-cost-activity';
import {
  type AssumptionValues,
  scenarioValues,
} from './infra-cost-assumptions';
import {
  FORECAST_INTERNALS,
  FORECAST_NOW,
  type ForecastBasis,
  type ForecastRow,
  type Play,
} from './infra-cost-forecast';
import {
  METER_CATALOG,
  type MeterId,
  type MonthlyBill,
  type MonthlyUsage,
  monthlyBill,
  NO_USAGE,
  type PlanetScaleTierId,
} from './infra-cost-model';

const DAYS_PER_MONTH = 30;
const BYTES_PER_GB = 1_000_000_000;

export type CloudflareReadings = {
  readonly workerRequests: number;
  readonly workerCpuMs: number;
  readonly objectRequests: number;
  readonly objectGbSeconds: number;
  readonly objectRowsRead: number;
  readonly objectRowsWritten: number;
  readonly objectStoredBytes: number;
  readonly r2ClassAOps: number;
  readonly r2ClassBOps: number;
  readonly r2StoredBytes: number;
  readonly logGb?: number;
};

export type PlanetScaleReadings = {
  readonly tier: PlanetScaleTierId;
  readonly storedBytes: number;
  readonly sentBytes: number;
};

export type MeteredReadings = {
  readonly days: number;
  readonly cloudflare: CloudflareReadings;
  readonly planetscale: PlanetScaleReadings;
};

export type ReconcileInput = {
  readonly mau: number;
  readonly actionCounts: ActionCounts;
  readonly readings: MeteredReadings;
  readonly world?: ForecastBasis;
  readonly expected?: AssumptionValues;
  readonly includeOwnLoad?: boolean;
};

export type MeterReconciliation = {
  readonly id: MeterId;
  readonly name: string;
  readonly metered: number;
  readonly predictedLow: number;
  readonly predictedExpected: number;
  readonly predictedHigh: number;
  readonly error: number;
  readonly relativeError: number | null;
  readonly withinRange: boolean;
  readonly meteredUsd: number;
  readonly predictedExpectedUsd: number;
  readonly usdError: number;
};

export type CostReconciliation = {
  readonly mau: number;
  readonly days: number;
  readonly meteredBill: MonthlyBill;
  readonly predictedLowUsd: number;
  readonly predictedExpectedUsd: number;
  readonly predictedHighUsd: number;
  readonly totalUsdError: number;
  readonly totalRelativeError: number | null;
  readonly withinRange: boolean;
  readonly meters: readonly MeterReconciliation[];
  readonly outOfRangeMeters: readonly MeterId[];
};

function assertNonNegative(name: string, value: number): void {
  assert.ok(
    Number.isFinite(value) && value >= 0,
    `${name} must be a non-negative finite number`
  );
}

function assertReadings(readings: MeteredReadings): void {
  assert.positive(readings.days, 'reconciliation readings need positive days');
  const { cloudflare, planetscale } = readings;
  assertNonNegative('workerRequests', cloudflare.workerRequests);
  assertNonNegative('workerCpuMs', cloudflare.workerCpuMs);
  assertNonNegative('objectRequests', cloudflare.objectRequests);
  assertNonNegative('objectGbSeconds', cloudflare.objectGbSeconds);
  assertNonNegative('objectRowsRead', cloudflare.objectRowsRead);
  assertNonNegative('objectRowsWritten', cloudflare.objectRowsWritten);
  assertNonNegative('objectStoredBytes', cloudflare.objectStoredBytes);
  assertNonNegative('r2ClassAOps', cloudflare.r2ClassAOps);
  assertNonNegative('r2ClassBOps', cloudflare.r2ClassBOps);
  assertNonNegative('r2StoredBytes', cloudflare.r2StoredBytes);
  assertNonNegative('logGb', cloudflare.logGb ?? 0);
  assertNonNegative('planetscale.storedBytes', planetscale.storedBytes);
  assertNonNegative('planetscale.sentBytes', planetscale.sentBytes);
}

export function monthlyUsageFromReadings(
  readings: MeteredReadings
): MonthlyUsage {
  assertReadings(readings);
  assert.positive(readings.days, 'reconciliation readings need positive days');
  const scale = DAYS_PER_MONTH / readings.days;
  const { cloudflare, planetscale } = readings;
  return {
    ...NO_USAGE,
    workerRequests: cloudflare.workerRequests * scale,
    workerCpuMs: cloudflare.workerCpuMs * scale,
    objectRequests: cloudflare.objectRequests * scale,
    objectGbSeconds: cloudflare.objectGbSeconds * scale,
    objectRowsRead: cloudflare.objectRowsRead * scale,
    objectRowsWritten: cloudflare.objectRowsWritten * scale,
    objectStoredGb: cloudflare.objectStoredBytes / BYTES_PER_GB,
    fileWrites: cloudflare.r2ClassAOps * scale,
    fileReads: cloudflare.r2ClassBOps * scale,
    filesStoredGb: cloudflare.r2StoredBytes / BYTES_PER_GB,
    logGb: (cloudflare.logGb ?? 0) * scale,
    databaseStoredGb: planetscale.storedBytes / BYTES_PER_GB,
    databaseSentGb: (planetscale.sentBytes * scale) / BYTES_PER_GB,
  };
}

export function scaleActionCountsToMonthly(
  counts: ActionCounts,
  days: number
): ActionCounts {
  assert.positive(days, 'action counts need positive observed days');
  const scale = DAYS_PER_MONTH / days;
  const scaled: Partial<Record<(typeof ACTION_IDS)[number], number>> = {};
  for (const id of ACTION_IDS) {
    const value = counts[id];
    if (value === undefined) continue;
    assertNonNegative(`actionCounts.${id}`, value);
    scaled[id] = value * scale;
  }
  return scaled;
}

function relativeError(error: number, expected: number): number | null {
  return expected === 0 ? null : error / expected;
}

function reconcileMeter(
  id: MeterId,
  usages: {
    readonly metered: number;
    readonly low: number;
    readonly expected: number;
    readonly high: number;
  }
): MeterReconciliation {
  const { name, usdPerUnit } = METER_CATALOG.specs[id];
  const predictedLow = Math.min(usages.low, usages.expected, usages.high);
  const predictedHigh = Math.max(usages.low, usages.expected, usages.high);
  const error = usages.metered - usages.expected;
  const meteredCost = usages.metered * usdPerUnit;
  const expectedCost = usages.expected * usdPerUnit;
  return {
    id,
    name,
    metered: usages.metered,
    predictedLow,
    predictedExpected: usages.expected,
    predictedHigh,
    error,
    relativeError: relativeError(error, usages.expected),
    withinRange:
      usages.metered >= predictedLow && usages.metered <= predictedHigh,
    meteredUsd: meteredCost,
    predictedExpectedUsd: expectedCost,
    usdError: meteredCost - expectedCost,
  };
}

export type ActionCountForecastInput = {
  readonly mau: number;
  readonly counts: ActionCounts;
  readonly values?: AssumptionValues;
  readonly world?: ForecastBasis;
  readonly includeOwnLoad?: boolean;
};

function playFromCounts(
  known: number,
  counts: ActionCounts,
  values: AssumptionValues,
  side: MeasuredSide
): Play {
  const used = usageOf(counts, side);
  const extraMoves = Math.max(
    0,
    values.movesPerMatch - FORECAST_INTERNALS.movesWhenMeasured
  );
  const onlineMoves = (counts.onlineMatch ?? 0) * extraMoves;
  const friendMoves = (counts.friendGame ?? 0) * extraMoves;
  const moves = onlineMoves + friendMoves;
  const onlinePerRow = FORECAST_INTERNALS.onlineMovesPerSavedRow;
  const friendPerRow = FORECAST_INTERNALS.friendMovesPerSavedRow;
  assert.positive(onlinePerRow, 'online moves per saved row must be positive');
  assert.positive(friendPerRow, 'friend moves per saved row must be positive');
  return {
    ...used,
    known,
    receipts: receiptCount(counts, side),
    roomMessages: used.roomMessages + moves,
    roomRows:
      used.roomRows +
      (side === 'before'
        ? moves
        : onlineMoves / onlinePerRow + friendMoves / friendPerRow),
  };
}

function sumOpens(counts: ActionCounts): number {
  return (
    (counts.openAfterFriend ?? 0) +
    (counts.openAfterPlay ?? 0) +
    (counts.openAfterPuzzles ?? 0) +
    (counts.openAfterGame ?? 0) +
    (counts.openAgain ?? 0) +
    (counts.openUnchanged ?? 0)
  );
}

function derivedActivityValues(
  known: number,
  counts: ActionCounts,
  values: AssumptionValues
): AssumptionValues {
  assert.positive(known, 'a forecast needs known players');
  const opensTotal = sumOpens(counts);
  return {
    ...values,
    opens: opensTotal / known,
    onlineMatches: (counts.onlineMatch ?? 0) / known,
    friendGames: (counts.friendGame ?? 0) / known,
    spaces: (counts.openSpace ?? counts.stopSpace ?? 0) / known,
  };
}

export function forecastFromActionCounts(
  input: ActionCountForecastInput
): ForecastRow {
  const values = input.values ?? scenarioValues('expected');
  const world = input.world ?? FORECAST_NOW;
  assert.positive(input.mau, 'a forecast needs people');
  assert.positive(world.monthsOfPlay, 'a forecast needs months of play');
  const known = input.mau * (1 - values.serverFree);
  assert.positive(known, 'a forecast needs known players');
  const played = playFromCounts(known, input.counts, values, world.side);
  const derived = derivedActivityValues(known, input.counts, values);
  const people = FORECAST_INTERNALS.peopleLoadFromPlay(
    input.mau,
    played,
    derived,
    world
  );
  const own =
    input.includeOwnLoad === false
      ? { statements: 0, usage: NO_USAGE }
      : FORECAST_INTERNALS.ownLoad(world, values);
  return FORECAST_INTERNALS.rowFromLoads(input.mau, people, own, derived);
}

function forecastRowFor(
  input: ReconcileInput,
  counts: ActionCounts,
  values: AssumptionValues
) {
  return forecastFromActionCounts({
    mau: input.mau,
    counts,
    values,
    world: input.world ?? FORECAST_NOW,
    ...(input.includeOwnLoad === undefined
      ? {}
      : { includeOwnLoad: input.includeOwnLoad }),
  });
}

export function reconcileForecast(input: ReconcileInput): CostReconciliation {
  const metered = monthlyUsageFromReadings(input.readings);
  const counts = scaleActionCountsToMonthly(
    input.actionCounts,
    input.readings.days
  );
  const expectedValues = input.expected ?? scenarioValues('expected');
  const lowRow = forecastRowFor(input, counts, scenarioValues('low'));
  const expectedRow = forecastRowFor(input, counts, expectedValues);
  const highRow = forecastRowFor(input, counts, scenarioValues('high'));
  const lowUsage = METER_CATALOG.usageFromBill(lowRow.bill);
  const expectedUsage = METER_CATALOG.usageFromBill(expectedRow.bill);
  const highUsage = METER_CATALOG.usageFromBill(highRow.bill);
  const meteredBill = monthlyBill(metered, input.readings.planetscale.tier);
  const meters = METER_CATALOG.ids.map((id) =>
    reconcileMeter(id, {
      metered: metered[id],
      low: lowUsage[id],
      expected: expectedUsage[id],
      high: highUsage[id],
    })
  );
  const predictedLowUsd = Math.min(
    lowRow.bill.totalUsd,
    expectedRow.bill.totalUsd,
    highRow.bill.totalUsd
  );
  const predictedHighUsd = Math.max(
    lowRow.bill.totalUsd,
    expectedRow.bill.totalUsd,
    highRow.bill.totalUsd
  );
  const predictedExpectedUsd = expectedRow.bill.totalUsd;
  const totalUsdError = meteredBill.totalUsd - predictedExpectedUsd;
  return {
    mau: input.mau,
    days: input.readings.days,
    meteredBill,
    predictedLowUsd,
    predictedExpectedUsd,
    predictedHighUsd,
    totalUsdError,
    totalRelativeError: relativeError(totalUsdError, predictedExpectedUsd),
    withinRange:
      meteredBill.totalUsd >= predictedLowUsd &&
      meteredBill.totalUsd <= predictedHighUsd,
    meters,
    outOfRangeMeters: meters
      .filter((meter) => !meter.withinRange)
      .map((meter) => meter.id),
  };
}
