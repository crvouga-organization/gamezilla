import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  compositeMauUsage,
  REPRESENTATIVE_MAU_MIX,
} from './infra-cost-benchmarks';
import {
  estimateMonthlyInfrastructureCost,
  estimateVariableUnitCost,
  PLANETSCALE_TIERS,
  type PlanetScaleTierId,
  scaleUsage,
  sumUsage,
  type WorkloadResourceUsage,
} from './infra-cost-model';

export const FORECAST_MAU_TIERS = [
  1_000, 10_000, 100_000, 1_000_000, 10_000_000,
] as const;

export const MONTHLY_BACKGROUND_OVERHEAD_AFTER: WorkloadResourceUsage = {
  workerInvocations: 134_000,
  workerCpuMs: 420_000,
  doRequests: 43_200,
  doWebSocketMessages: 0,
  doActiveMs: 43_200 * 15,
  doKvReads: 0,
  doKvWrites: 0,
  doKvDeletes: 0,
  planetScaleQueries: 86_400,
  planetScaleWrites: 0,
  networkMessages: 134_000,
  networkBytes: 32_000_000,
  observabilityBytes: 180_000_000,
};

export type ScaleForecastRow = {
  readonly mau: number;
  readonly dau: number;
  readonly peakQps: number;
  readonly planetScaleTier: PlanetScaleTierId;
  readonly fixedCostUsd: number;
  readonly variableOverageUsd: number;
  readonly totalMonthlyUsd: number;
  readonly costPerMauUsd: number;
  readonly costPerDauUsd: number;
  readonly costPerPlayerHourUsd: number;
  readonly costPerCompletedGameUsd: number;
  readonly grossMarginPctAtConservativeArpu: number;
  readonly primaryBottleneck: string;
};

export type AttributionCategory =
  | 'resource-reduction'
  | 'pricing-model-correction';

export type CostAttributionStep = {
  readonly id: string;
  readonly label: string;
  readonly category: AttributionCategory;
  readonly beforeUsdPerMau: number;
  readonly afterUsdPerMau: number;
  readonly deltaUsdPerMau: number;
  readonly shareOfTotalSavingsPct: number;
  readonly explanation: string;
};

export type CostAttributionWaterfall = {
  readonly baselineUsdPerMau: number;
  readonly finalUsdPerMau: number;
  readonly totalSavingsUsdPerMau: number;
  readonly resourceReductionSavingsUsdPerMau: number;
  readonly pricingCorrectionSavingsUsdPerMau: number;
  readonly resourceReductionSharePct: number;
  readonly pricingCorrectionSharePct: number;
  readonly steps: readonly CostAttributionStep[];
};

const DAU_MAU_RATIO = 0.25;
const PEAK_TO_AVG_FACTOR = 4.0;
const SECONDS_PER_MONTH = 30 * 24 * 3_600;
const PLAYER_HOURS_PER_MAU = 10;
const CONSERVATIVE_NET_ARPU_USD = 0.5;
const POSTGRES_KB_PER_MAU = 50;
const DO_KB_PER_MAU = 20;
const R2_KB_PER_MAU = 50;

function selectPlanetScaleTier(peakQps: number): PlanetScaleTierId {
  const ordered: readonly PlanetScaleTierId[] = [
    'PS_DEV_AWS_ARM',
    'PS_10',
    'PS_40',
    'PS_80',
    'PS_160',
  ];
  for (const id of ordered) {
    if (peakQps <= PLANETSCALE_TIERS[id].maxSustainedQps * 0.75) {
      return id;
    }
  }
  return 'PS_160';
}

export function buildScaleForecast(
  phase: 'before' | 'after' = 'after',
  mauTiers: readonly number[] = FORECAST_MAU_TIERS
): readonly ScaleForecastRow[] {
  const perMau = compositeMauUsage(phase);
  const gamesPerMau =
    REPRESENTATIVE_MAU_MIX['purely-local-game'] +
    REPRESENTATIVE_MAU_MIX['ordinary-multiplayer-game'] +
    REPRESENTATIVE_MAU_MIX['async-multiplayer-game'];

  return mauTiers.map((mau) => {
    const dau = Math.round(mau * DAU_MAU_RATIO);
    const totalUsage = sumUsage([
      scaleUsage(perMau, mau),
      MONTHLY_BACKGROUND_OVERHEAD_AFTER,
    ]);
    const peakQps =
      (totalUsage.planetScaleQueries / SECONDS_PER_MONTH) * PEAK_TO_AVG_FACTOR;
    const planetScaleTier = selectPlanetScaleTier(peakQps);

    const monthly = estimateMonthlyInfrastructureCost({
      usage: totalUsage,
      planetScaleTier,
      planetScaleStorageGb: Math.max(
        1,
        (mau * POSTGRES_KB_PER_MAU) / 1_000_000
      ),
      doStorageGb: Math.max(0.5, (mau * DO_KB_PER_MAU) / 1_000_000),
      r2StorageGb: Math.max(1, (mau * R2_KB_PER_MAU) / 1_000_000),
    });

    const totalRevenueUsd = mau * CONSERVATIVE_NET_ARPU_USD;
    const grossMarginPctAtConservativeArpu =
      totalRevenueUsd > 0
        ? ((totalRevenueUsd - monthly.totalMonthlyUsd) / totalRevenueUsd) * 100
        : 0;

    const primaryBottleneck =
      planetScaleTier === 'PS_DEV_AWS_ARM'
        ? 'Fixed base plans (well within included allowances)'
        : monthly.breakdown.planetScaleFixedUsd >= monthly.variableOverageUsd
          ? `PlanetScale ${planetScaleTier} capacity (${Math.round(peakQps)} peak QPS)`
          : 'Cloudflare Workers + Durable Objects variable overage';

    return {
      mau,
      dau,
      peakQps,
      planetScaleTier,
      fixedCostUsd: monthly.fixedCostUsd,
      variableOverageUsd: monthly.variableOverageUsd,
      totalMonthlyUsd: monthly.totalMonthlyUsd,
      costPerMauUsd: monthly.totalMonthlyUsd / mau,
      costPerDauUsd: monthly.totalMonthlyUsd / Math.max(1, dau),
      costPerPlayerHourUsd:
        monthly.totalMonthlyUsd / (mau * PLAYER_HOURS_PER_MAU),
      costPerCompletedGameUsd: monthly.totalMonthlyUsd / (mau * gamesPerMau),
      grossMarginPctAtConservativeArpu,
      primaryBottleneck,
    };
  });
}

const STATIC_ATTRIBUTION_STEPS = [
  {
    id: 'do-hibernation-and-idle-storm',
    label: 'Remove PubSubHub 120s residency timer & background idle storms',
    category: 'resource-reduction' as const,
    beforeUsdPerMau: 0.058467,
    afterUsdPerMau: 0.00512,
    explanation:
      'Removed 2-minute anti-hibernation timer, cron wakeups, and background LiveSessionReporter/auth polling.',
  },
  {
    id: 'pubsub-zero-kv-and-sampling-pass1',
    label: 'Zero PubSub DO storage ops, bearer cache & 5% trace sampling',
    category: 'resource-reduction' as const,
    beforeUsdPerMau: 0.00512,
    afterUsdPerMau: 0.000651,
    explanation:
      'Moved PubSub subscriptions to WebSocket attachments (0 storage ops), cached bearer auth, and sampled traces.',
  },
  {
    id: 'idle-30m-backoff-and-1pct-tracing',
    label: '30m push-covered idle backoff, 30m auth revalidation & 1% tracing',
    category: 'resource-reduction' as const,
    beforeUsdPerMau: 0.000651,
    afterUsdPerMau: 0.000592,
    explanation:
      'Cut foreground idle traffic from 27 to 4 invocations/hr and lowered production trace sampling to 1%.',
  },
  {
    id: 'sqlite-do-pricing-correction',
    label: 'Correct DO storage billing from legacy KV to deployed SQLite DOs',
    category: 'pricing-model-correction' as const,
    beforeUsdPerMau: 0.000592,
    afterUsdPerMau: 0.000524,
    explanation:
      'Pricing correction only: RoomServer and PubSubHub already deploy as new_sqlite_classes ($0.001/M reads vs $0.20/M legacy KV).',
  },
  {
    id: 'authoritative-do-multiplayer-and-single-row-commit',
    label:
      'Authoritative Room DO multiplayer & single-row inline-dedup commits',
    category: 'resource-reduction' as const,
    beforeUsdPerMau: 0.000524,
    afterUsdPerMau: 0.0003471265,
    explanation:
      'Executed live turn moves inside MatchRoom DO (0 Worker invocations & 0 PlanetScale queries per move) with 1 SQLite row written per move.',
  },
] as const;

export function buildCostAttributionWaterfall(): CostAttributionWaterfall {
  const finalUsd = estimateVariableUnitCost(
    compositeMauUsage('after')
  ).totalVariableUsd;
  const rawSteps = [
    ...STATIC_ATTRIBUTION_STEPS,
    {
      id: 'coalesced-do-commits-warm-skip-60m-idle-0.1pct-tracing',
      label:
        'Coalesced 20-move DO batch commits, warm-boot refresh skip, 60m idle backoff & 0.1% tracing',
      category: 'resource-reduction' as const,
      beforeUsdPerMau: 0.0003471265,
      afterUsdPerMau: finalUsd,
      explanation:
        'Buffered ongoing live moves into coalesced 20-event SQLite rows (40 to 2 writes/game) backed by HMAC receipts, skipped redundant warm auth refreshes within 30m, raised push-covered idle backoff to 60m, and lowered healthy trace sampling to 0.1%.',
    },
  ];
  const baselineUsdPerMau = STATIC_ATTRIBUTION_STEPS[0].beforeUsdPerMau;
  const totalSavingsUsdPerMau = baselineUsdPerMau - finalUsd;
  assert.positive(
    totalSavingsUsdPerMau,
    'total savings per MAU must be positive'
  );
  let resourceReductionSavingsUsdPerMau = 0;
  let pricingCorrectionSavingsUsdPerMau = 0;
  const steps: CostAttributionStep[] = rawSteps.map((raw) => {
    assert.positive(
      totalSavingsUsdPerMau,
      'total savings per MAU must be positive'
    );
    const deltaUsdPerMau = raw.beforeUsdPerMau - raw.afterUsdPerMau;
    if (raw.category === 'resource-reduction') {
      resourceReductionSavingsUsdPerMau += deltaUsdPerMau;
    } else {
      pricingCorrectionSavingsUsdPerMau += deltaUsdPerMau;
    }
    return {
      ...raw,
      deltaUsdPerMau,
      shareOfTotalSavingsPct: (deltaUsdPerMau / totalSavingsUsdPerMau) * 100,
    };
  });
  return {
    baselineUsdPerMau,
    finalUsdPerMau: finalUsd,
    totalSavingsUsdPerMau,
    resourceReductionSavingsUsdPerMau,
    pricingCorrectionSavingsUsdPerMau,
    resourceReductionSharePct:
      (resourceReductionSavingsUsdPerMau / totalSavingsUsdPerMau) * 100,
    pricingCorrectionSharePct:
      (pricingCorrectionSavingsUsdPerMau / totalSavingsUsdPerMau) * 100,
    steps,
  };
}
