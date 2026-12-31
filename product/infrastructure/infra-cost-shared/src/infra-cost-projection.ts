import { assert } from '@platform/assert-shared/singleton';
import {
  ASSUMPTION_IDS,
  type AssumptionId,
  type AssumptionValues,
  assumptionValues,
  COST_ASSUMPTIONS,
  type CostAssumption,
  MEASURED_PRODUCTION_WEEK,
  type ProductionUsage,
  scenarioValues,
} from './infra-cost-assumptions';
import {
  FORECAST_MAU_TIERS,
  FORECAST_NOW,
  type ForecastBasis,
  type ForecastRow,
  forecastAt,
} from './infra-cost-forecast';
import { METER_CATALOG, meteredUsd } from './infra-cost-model';

const DRAWS = 2_000;
const LIKELY_LOW = 0.1;
const LIKELY_HIGH = 0.9;
const UINT32 = 0x1_0000_0000;
const SEED = 20_261_226;
const MILLION = 1_000_000;

export const TARGET_USD_PER_MILLION_MATCHES = 5.6;

export type MatchCostRange = {
  readonly matches: number;
  readonly targetUsd: number;
  readonly publicUsd: number;
  readonly expectedUsdPerMillion: number;
  readonly ratioToTarget: number;
  readonly likelyLowUsdPerMillion: number;
  readonly middleUsdPerMillion: number;
  readonly likelyHighUsdPerMillion: number;
  readonly bestUsdPerMillion: number;
  readonly worstUsdPerMillion: number;
};

export type CostRange = {
  readonly mau: number;
  readonly likeliest: ForecastRow;
  readonly middleUsd: number;
  readonly likelyLowUsd: number;
  readonly likelyHighUsd: number;
  readonly bestUsd: number;
  readonly worstUsd: number;
  readonly matchCost: MatchCostRange;
};

function repeatableDraws(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / UINT32;
  };
}

export function drawAssumption(
  { low, expected, high }: CostAssumption,
  chance: number
): number {
  if (low === high) return expected;
  assert.positive(low, 'an assumption can be compared by its ratio');
  const width = Math.log(high / low);
  assert.ok(width !== 0, 'an assumption range must have a width');
  const mode = Math.log(expected / low) / width;
  const share =
    chance < mode
      ? Math.sqrt(chance * mode)
      : 1 - Math.sqrt((1 - chance) * (1 - mode));
  return low * Math.exp(share * width);
}

function quantile(sorted: readonly number[], share: number): number {
  const value = sorted[Math.floor(share * (sorted.length - 1))];
  assert.defined(value, 'a quantile needs draws');
  return value;
}

function around(assumption: CostAssumption, expected: number): CostAssumption {
  const rising = assumption.low <= assumption.high;
  const least = Math.min(assumption.low, assumption.high, expected);
  const most = Math.max(assumption.low, assumption.high, expected);
  return {
    ...assumption,
    expected,
    low: rising ? least : most,
    high: rising ? most : least,
  };
}

function matchSample(row: ForecastRow, values: AssumptionValues) {
  const known = row.mau * (1 - values.serverFree);
  const matches = (known * (values.onlineMatches + values.friendGames)) / 2;
  assert.positive(matches, 'match cost requires positive matches');
  const publicUsd = meteredUsd(METER_CATALOG.usageFromBill(row.bill));
  return {
    matches,
    publicUsd,
    usdPerMillion: (publicUsd / matches) * MILLION,
  };
}

function buildMatchCostRange(input: {
  readonly likeliestRow: ForecastRow;
  readonly expected: AssumptionValues;
  readonly sortedRates: readonly number[];
  readonly edgeRates: readonly [number, number];
}): MatchCostRange {
  const { likeliestRow, expected, sortedRates, edgeRates } = input;
  const sample = matchSample(likeliestRow, expected);
  const first = sortedRates[0];
  const last = sortedRates[sortedRates.length - 1];
  assert.defined(first, 'match cost range needs draws');
  assert.defined(last, 'match cost range needs draws');
  return {
    matches: sample.matches,
    targetUsd: TARGET_USD_PER_MILLION_MATCHES,
    publicUsd: sample.publicUsd,
    expectedUsdPerMillion: sample.usdPerMillion,
    ratioToTarget: sample.usdPerMillion / TARGET_USD_PER_MILLION_MATCHES,
    likelyLowUsdPerMillion: quantile(sortedRates, LIKELY_LOW),
    middleUsdPerMillion: quantile(sortedRates, 0.5),
    likelyHighUsdPerMillion: quantile(sortedRates, LIKELY_HIGH),
    bestUsdPerMillion: Math.min(first, edgeRates[0], edgeRates[1]),
    worstUsdPerMillion: Math.max(last, edgeRates[0], edgeRates[1]),
  };
}

export function projectCost(
  mau: number,
  world: ForecastBasis = FORECAST_NOW,
  expected: AssumptionValues = scenarioValues('expected')
): CostRange {
  const next = repeatableDraws(SEED);
  const totals: number[] = [];
  const matchRates: number[] = [];
  for (let i = 0; i < DRAWS; i += 1) {
    const drawn = assumptionValues((assumption, id) =>
      drawAssumption(around(assumption, expected[id]), next())
    );
    const row = forecastAt(mau, drawn, world);
    totals.push(row.bill.totalUsd);
    matchRates.push(matchSample(row, drawn).usdPerMillion);
  }
  const sortedTotals = totals.toSorted((a, b) => a - b);
  const sortedRates = matchRates.toSorted((a, b) => a - b);
  const lowValues = scenarioValues('low');
  const highValues = scenarioValues('high');
  const lowRow = forecastAt(mau, lowValues, world);
  const highRow = forecastAt(mau, highValues, world);
  const likeliest = forecastAt(mau, expected, world);
  const edgeRates: readonly [number, number] = [
    matchSample(lowRow, lowValues).usdPerMillion,
    matchSample(highRow, highValues).usdPerMillion,
  ];
  return {
    mau,
    likeliest,
    middleUsd: quantile(sortedTotals, 0.5),
    likelyLowUsd: quantile(sortedTotals, LIKELY_LOW),
    likelyHighUsd: quantile(sortedTotals, LIKELY_HIGH),
    bestUsd: lowRow.bill.totalUsd,
    worstUsd: highRow.bill.totalUsd,
    matchCost: buildMatchCostRange({
      likeliestRow: likeliest,
      expected,
      sortedRates,
      edgeRates,
    }),
  };
}

export function projectCosts(
  world: ForecastBasis = FORECAST_NOW,
  expected: AssumptionValues = scenarioValues('expected')
): readonly CostRange[] {
  return FORECAST_MAU_TIERS.map((mau) => projectCost(mau, world, expected));
}

export type CostSensitivity = {
  readonly id: AssumptionId;
  readonly assumption: CostAssumption;
  readonly lowUsd: number;
  readonly highUsd: number;
  readonly swingUsd: number;
};

export function costSensitivity(mau: number): readonly CostSensitivity[] {
  const expected = scenarioValues('expected');
  return ASSUMPTION_IDS.map((id) => {
    const assumption: CostAssumption = COST_ASSUMPTIONS[id];
    const withValue = (value: number) =>
      forecastAt(mau, { ...expected, [id]: value }).bill.totalUsd;
    const lowUsd = withValue(assumption.low);
    const highUsd = withValue(assumption.high);
    return { id, assumption, lowUsd, highUsd, swingUsd: highUsd - lowUsd };
  }).toSorted((a, b) => b.swingUsd - a.swingUsd);
}

export type AssumptionReading = {
  readonly id: AssumptionId;
  readonly label: string;
  readonly measured: number;
  readonly assumption: CostAssumption;
  readonly withinRange: boolean;
};

function readingOf(id: AssumptionId, measured: number): AssumptionReading {
  const assumption: CostAssumption = COST_ASSUMPTIONS[id];
  return {
    id,
    label: assumption.label,
    measured,
    assumption,
    withinRange: measured >= assumption.low && measured <= assumption.high,
  };
}

export function readAssumptions(
  production: ProductionUsage
): readonly AssumptionReading[] {
  const { workerRequests: requests, days, r2StoredBytes: files } = production;
  if (requests <= 0 || days <= 0) return [];
  assert.positive(requests, 'readings need requests');
  assert.positive(days, 'readings need days');
  const recorded = MEASURED_PRODUCTION_WEEK;
  assert.positive(recorded.days, 'the recorded week has days');
  assert.positive(recorded.workerRequests, 'the recorded week has requests');
  assert.positive(recorded.r2StoredBytes, 'the recorded week has files');
  const recordedPerDay = recorded.workerRequests / recorded.days;
  assert.positive(recordedPerDay, 'the recorded week has requests every day');
  return [
    readingOf('cpuMsPerRequest', production.workerCpuMs / requests),
    readingOf('ownTraffic', requests / days / recordedPerDay),
    readingOf('ownFiles', files / recorded.r2StoredBytes),
  ];
}

export function projectFromProduction(
  production: ProductionUsage
): readonly CostRange[] {
  const cpu = readAssumptions(production).find(
    (reading) => reading.id === 'cpuMsPerRequest'
  );
  const expected = scenarioValues('expected');
  return projectCosts(
    { ...FORECAST_NOW, production, ownAsMeasured: true },
    cpu === undefined
      ? expected
      : { ...expected, cpuMsPerRequest: cpu.measured }
  );
}
