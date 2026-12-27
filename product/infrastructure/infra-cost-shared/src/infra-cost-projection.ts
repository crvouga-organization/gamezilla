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
  forecastAt,
  type ScaleForecastRow,
} from './infra-cost-forecast';
import { PROVIDER_PRICING } from './infra-cost-model';

const DRAWS = 2_000;
const LIKELY_LOW = 0.1;
const LIKELY_HIGH = 0.9;
const UINT32 = 0x1_0000_0000;
const SEED = 20_261_226;

export type CostRange = {
  readonly mau: number;
  readonly likeliest: ScaleForecastRow;
  readonly middleUsd: number;
  readonly likelyLowUsd: number;
  readonly likelyHighUsd: number;
  readonly bestUsd: number;
  readonly worstUsd: number;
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
  const width = high - low;
  assert.ok(width !== 0, 'an assumption range must have a width');
  const mode = (expected - low) / width;
  const share =
    chance < mode
      ? Math.sqrt(chance * mode)
      : 1 - Math.sqrt((1 - chance) * (1 - mode));
  return low + share * width;
}

function quantile(sorted: readonly number[], share: number): number {
  const value = sorted[Math.floor(share * (sorted.length - 1))];
  assert.defined(value, 'a quantile needs draws');
  return value;
}

export function projectCost(
  mau: number,
  production: ProductionUsage = MEASURED_PRODUCTION_WEEK,
  expected: AssumptionValues = scenarioValues('expected')
): CostRange {
  const next = repeatableDraws(SEED);
  const totals = Array.from({ length: DRAWS }, () => {
    const values = assumptionValues((assumption, id) =>
      drawAssumption(around(assumption, expected[id]), next())
    );
    return forecastAt(mau, values, production).totalMonthlyUsd;
  }).toSorted((a, b) => a - b);
  return {
    mau,
    likeliest: forecastAt(mau, expected, production),
    middleUsd: quantile(totals, 0.5),
    likelyLowUsd: quantile(totals, LIKELY_LOW),
    likelyHighUsd: quantile(totals, LIKELY_HIGH),
    bestUsd: forecastAt(mau, scenarioValues('low'), production).totalMonthlyUsd,
    worstUsd: forecastAt(mau, scenarioValues('high'), production)
      .totalMonthlyUsd,
  };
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

export function projectCosts(
  production: ProductionUsage = MEASURED_PRODUCTION_WEEK,
  expected: AssumptionValues = scenarioValues('expected')
): readonly CostRange[] {
  return FORECAST_MAU_TIERS.map((mau) =>
    projectCost(mau, production, expected)
  );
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
      forecastAt(mau, { ...expected, [id]: value }).totalMonthlyUsd;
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

export function readAssumptions(
  production: ProductionUsage
): readonly AssumptionReading[] {
  const { workerRequests: requests, r2ClassAOps: writes } = production;
  if (requests <= 0 || writes <= 0) return [];
  assert.positive(requests, 'readings need requests');
  assert.positive(writes, 'readings need archive writes');
  const memoryGb = PROVIDER_PRICING.cloudflare.doMemoryGbPerInstance;
  assert.positive(memoryGb, 'Durable Object memory must be positive');
  const measured: Partial<Record<AssumptionId, number>> = {
    cpuMsPerRequest: production.workerCpuMs / requests,
    objectRequestsPerRequest: production.objectRequests / requests,
    objectSecondsPerRequest: production.objectGbSeconds / memoryGb / requests,
    rowsWrittenPerRequest: production.objectRowsWritten / requests,
    archiveWritesPerRequest: writes / requests,
    archiveReadsPerWrite: production.r2ClassBOps / writes,
  };
  return ASSUMPTION_IDS.flatMap((id) => {
    const value = measured[id];
    if (value === undefined || value <= 0) return [];
    const assumption: CostAssumption = COST_ASSUMPTIONS[id];
    return [
      {
        id,
        label: assumption.label,
        measured: value,
        assumption,
        withinRange: value >= assumption.low && value <= assumption.high,
      },
    ];
  });
}

export function projectFromProduction(
  production: ProductionUsage
): readonly CostRange[] {
  const readings = readAssumptions(production);
  const expected = assumptionValues(
    (assumption, id) =>
      readings.find((reading) => reading.id === id)?.measured ??
      assumption.expected
  );
  return projectCosts(production, expected);
}
