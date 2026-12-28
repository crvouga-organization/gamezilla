import { assert } from '@platform/assert-shared/singleton';
import { LIVE_HEARTBEAT_MS } from '@product/observatory-shared/live-reporting';
import { LIVE_SESSIONS_KEPT } from '@product/observatory-shared/live-session';
import {
  type AssumptionValues,
  MEASURED_PRODUCTION_WEEK,
  type ProductionUsage,
  scenarioValues,
} from './infra-cost-assumptions';
import {
  compositeMauUsage,
  REPRESENTATIVE_MAU_MIX,
  STANDARD_WORKLOAD_BENCHMARKS,
  type WorkloadId,
} from './infra-cost-benchmarks';
import {
  estimateMonthlyInfrastructureCost,
  estimateVariableUnitCost,
  type MonthlyInfrastructureCost,
  PLANETSCALE_TIERS,
  type PlanetScaleTierId,
  PROVIDER_PRICING,
  scaleUsage,
  sumUsage,
  type WorkloadResourceUsage,
} from './infra-cost-model';

export const FORECAST_MAU_TIERS = [
  1_000, 10_000, 100_000, 1_000_000, 10_000_000,
] as const;

export type ScaleForecastRow = {
  readonly mau: number;
  readonly dau: number;
  readonly requestsPerMau: number;
  readonly peakQps: number;
  readonly planetScaleTier: PlanetScaleTierId;
  readonly databaseFits: boolean;
  readonly fixedCostUsd: number;
  readonly variableOverageUsd: number;
  readonly totalMonthlyUsd: number;
  readonly breakdown: MonthlyInfrastructureCost['breakdown'];
  readonly costPerMauUsd: number;
  readonly costPerDauUsd: number;
  readonly costPerPlayerHourUsd: number;
  readonly costPerCompletedGameUsd: number;
  readonly grossMarginPctAtConservativeArpu: number;
  readonly primaryBottleneck: string;
};

type AttributionCategory = 'resource-reduction' | 'pricing-model-correction';

type CostAttributionStep = {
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
const DAYS_PER_MONTH = 30;
const SECONDS_PER_MONTH = DAYS_PER_MONTH * 24 * 3_600;
const MINUTES_PER_MONTH = SECONDS_PER_MONTH / 60;
const HOUR_MS = 3_600_000;
const BYTES_PER_GB = 1_000_000_000;
const KB_PER_GB = 1_000_000;
const CONSERVATIVE_NET_ARPU_USD = 0.5;
const ARCHIVE_WRITES_PER_SECOND_AT_MOST = 2;
const METRIC_SAVES_PER_SECOND_AT_MOST = 1;
const REQUESTS_PER_PAGE_REPORT = 2;
const ROWS_PER_PAGE_REPORT = 2;
const STATEMENTS_PER_REQUEST = 2;
const HOURS_PER_MONTH = DAYS_PER_MONTH * 24;
const READS_TO_TURN_SOMEONE_AWAY = 2;
const WRITES_PER_PRESENCE_REPORT = 2;

export const FORECAST_PAGE_REPORTS_PER_MINUTE = 120;

const NO_USAGE = scaleUsage(compositeMauUsage('after'), 0);
const ONLINE_GAMES_PER_MAU =
  REPRESENTATIVE_MAU_MIX['ordinary-multiplayer-game'] +
  REPRESENTATIVE_MAU_MIX['async-multiplayer-game'];
const GAMES_PER_MAU =
  REPRESENTATIVE_MAU_MIX['purely-local-game'] + ONLINE_GAMES_PER_MAU;

function productionBase(production: ProductionUsage): WorkloadResourceUsage {
  const memoryGb = PROVIDER_PRICING.cloudflare.doMemoryGbPerInstance;
  assert.positive(memoryGb, 'Durable Object memory must be positive');
  const { days } = production;
  const monthly = (total: number) => {
    assert.positive(days, 'measured production needs whole days');
    return (total / days) * DAYS_PER_MONTH;
  };
  const requests = monthly(production.workerRequests);
  return {
    ...NO_USAGE,
    workerInvocations: requests,
    workerCpuMs: monthly(production.workerCpuMs),
    doRequests: monthly(production.objectRequests),
    doActiveMs: (monthly(production.objectGbSeconds) / memoryGb) * 1_000,
    doKvReads: monthly(production.objectRowsRead),
    doKvWrites: monthly(production.objectRowsWritten),
    planetScaleQueries: requests * STATEMENTS_PER_REQUEST,
    r2ClassAOps: monthly(production.r2ClassAOps),
    r2ClassBOps: monthly(production.r2ClassBOps),
  };
}

type PresenceUsage = {
  readonly requests: number;
  readonly queries: number;
  readonly writes: number;
};

function presenceUsage(mau: number, values: AssumptionValues): PresenceUsage {
  assert.positive(LIVE_HEARTBEAT_MS, 'the heartbeat interval must be positive');
  const online = (mau * values.playerHours) / HOURS_PER_MONTH;
  assert.positive(online, 'a forecast needs people online');
  const listed = mau * Math.min(1, LIVE_SESSIONS_KEPT / online);
  const reports =
    listed *
    (values.sessions * 2 +
      values.playerHours * (HOUR_MS / LIVE_HEARTBEAT_MS) +
      values.activityChanges);
  const turnedAway = (mau - listed) * (values.sessions + values.playerHours);
  return {
    requests: reports + turnedAway,
    queries:
      reports +
      listed * values.sessions +
      turnedAway * READS_TO_TURN_SOMEONE_AWAY,
    writes: reports * WRITES_PER_PRESENCE_REPORT,
  };
}

function pageReports(mau: number, values: AssumptionValues): number {
  return Math.min(
    mau * values.sessions * values.pageReportsPerSession,
    FORECAST_PAGE_REPORTS_PER_MINUTE * MINUTES_PER_MONTH
  );
}

function benchmarkStatements(ids: readonly WorkloadId[]): number {
  return STANDARD_WORKLOAD_BENCHMARKS.filter(({ id }) =>
    ids.includes(id)
  ).reduce(
    (total, { id, after }) =>
      total +
      REPRESENTATIVE_MAU_MIX[id] *
        (after.planetScaleQueries + after.planetScaleWrites),
    0
  );
}

const STATEMENTS_NOW_MEASURED = benchmarkStatements([
  'warm-registered-bootstrap',
  'ordinary-multiplayer-game',
  'async-multiplayer-game',
  'matchmaking-search',
]);

function statementsBeyondBenchmarks(
  mau: number,
  values: AssumptionValues
): number {
  const opens =
    values.sessions * (values.statementsPerOpen + values.changedQueriesPerOpen);
  const games =
    values.playIntensity *
    ONLINE_GAMES_PER_MAU *
    values.statementsPerOnlineGame;
  return mau * (opens + games - values.playIntensity * STATEMENTS_NOW_MEASURED);
}

function growthUsage(
  mau: number,
  values: AssumptionValues
): WorkloadResourceUsage {
  const play = scaleUsage(
    compositeMauUsage('after'),
    mau * values.playIntensity
  );
  const presence = presenceUsage(mau, values);
  const pages = pageReports(mau, values);
  const requests =
    play.workerInvocations +
    presence.requests +
    pages * REQUESTS_PER_PAGE_REPORT;
  assert.positive(
    values.businessEventsPerWrite,
    'a business event write must carry events'
  );
  const businessWrites =
    (mau * values.businessEvents) / values.businessEventsPerWrite;
  const archiveWrites =
    Math.min(
      requests * values.archiveWritesPerRequest,
      ARCHIVE_WRITES_PER_SECOND_AT_MOST * SECONDS_PER_MONTH
    ) + businessWrites;
  const sharedAwakeMs =
    Math.min(
      requests * values.objectSecondsPerRequest,
      values.sharedObjects * SECONDS_PER_MONTH
    ) * 1_000;
  return {
    ...play,
    workerInvocations: requests,
    workerCpuMs: requests * values.cpuMsPerRequest,
    doRequests: play.doRequests + requests * values.objectRequestsPerRequest,
    doActiveMs: play.doActiveMs + sharedAwakeMs,
    doKvWrites:
      play.doKvWrites +
      pages * ROWS_PER_PAGE_REPORT +
      Math.min(
        requests * values.rowsWrittenPerRequest,
        METRIC_SAVES_PER_SECOND_AT_MOST * SECONDS_PER_MONTH * values.rowsPerSave
      ),
    planetScaleQueries:
      play.planetScaleQueries +
      presence.queries +
      statementsBeyondBenchmarks(mau, values),
    planetScaleWrites: play.planetScaleWrites + presence.writes,
    observabilityBytes: requests * values.logBytesPerRequest,
    r2ClassAOps: archiveWrites,
    r2ClassBOps: archiveWrites * values.archiveReadsPerWrite,
  };
}

const TIERS_BY_SIZE: readonly PlanetScaleTierId[] = [
  'PS_DEV_AWS_ARM',
  'PS_10',
  'PS_20',
  'PS_40',
  'PS_80',
  'PS_160',
];

function selectPlanetScaleTier(neededQps: number): {
  readonly id: PlanetScaleTierId;
  readonly fits: boolean;
} {
  const id = TIERS_BY_SIZE.find(
    (tier) => neededQps <= PLANETSCALE_TIERS[tier].maxSustainedQps
  );
  return id === undefined ? { id: 'PS_160', fits: false } : { id, fits: true };
}

const COST_LINE_NAMES: Readonly<
  Record<keyof MonthlyInfrastructureCost['breakdown'], string>
> = {
  cloudflareFixedUsd: 'Cloudflare base plan',
  planetScaleFixedUsd: 'Database plan',
  workersOverageUsd: 'Worker requests and processor time',
  doRequestsOverageUsd: 'Durable Object calls',
  doDurationOverageUsd: 'Durable Object awake time',
  doStorageOverageUsd: 'Durable Object rows and storage',
  r2OverageUsd: 'Telemetry archive and files',
  planetScaleStorageOverageUsd: 'Database storage',
  observabilityOverageUsd: 'Platform logs',
};

const COST_LINE_KEYS = [
  'cloudflareFixedUsd',
  'planetScaleFixedUsd',
  'workersOverageUsd',
  'doRequestsOverageUsd',
  'doDurationOverageUsd',
  'doStorageOverageUsd',
  'r2OverageUsd',
  'planetScaleStorageOverageUsd',
  'observabilityOverageUsd',
] as const;

export type CostLine = { readonly name: string; readonly usd: number };

export function costLines(
  breakdown: MonthlyInfrastructureCost['breakdown']
): readonly CostLine[] {
  return COST_LINE_KEYS.map((key) => ({
    name: COST_LINE_NAMES[key],
    usd: breakdown[key],
  })).toSorted((a, b) => b.usd - a.usd);
}

export function forecastAt(
  mau: number,
  values: AssumptionValues = scenarioValues('expected'),
  production: ProductionUsage = MEASURED_PRODUCTION_WEEK
): ScaleForecastRow {
  assert.positive(mau, 'a forecast needs people');
  const growth = growthUsage(mau, values);
  const usage = sumUsage([productionBase(production), growth]);
  const peakQps =
    ((usage.planetScaleQueries + usage.planetScaleWrites) / SECONDS_PER_MONTH) *
    values.peakToAverage;
  const tier = selectPlanetScaleTier(peakQps * values.databaseHeadroom);
  const monthly = estimateMonthlyInfrastructureCost({
    usage,
    planetScaleTier: tier.id,
    planetScaleStorageGb: (mau * values.databaseKbPerPerson) / KB_PER_GB,
    doStorageGb:
      production.objectStoredBytes / BYTES_PER_GB +
      (mau * values.objectKbPerPerson) / KB_PER_GB,
    r2StorageGb:
      production.r2StoredBytes / BYTES_PER_GB +
      (mau * values.fileKbPerPerson) / KB_PER_GB,
  });
  const dau = Math.round(mau * DAU_MAU_RATIO);
  const revenueUsd = mau * CONSERVATIVE_NET_ARPU_USD;
  assert.positive(revenueUsd, 'forecast revenue must be positive');
  const totalUsd = monthly.totalMonthlyUsd;
  const dearest = costLines(monthly.breakdown)[0];
  return {
    mau,
    dau,
    requestsPerMau: growth.workerInvocations / mau,
    peakQps,
    planetScaleTier: tier.id,
    databaseFits: tier.fits,
    fixedCostUsd: monthly.fixedCostUsd,
    variableOverageUsd: monthly.variableOverageUsd,
    totalMonthlyUsd: totalUsd,
    breakdown: monthly.breakdown,
    costPerMauUsd: totalUsd / mau,
    costPerDauUsd: totalUsd / Math.max(1, dau),
    costPerPlayerHourUsd: totalUsd / (mau * values.playerHours),
    costPerCompletedGameUsd: totalUsd / (mau * GAMES_PER_MAU),
    grossMarginPctAtConservativeArpu:
      ((revenueUsd - totalUsd) / revenueUsd) * 100,
    primaryBottleneck: tier.fits
      ? `${dearest?.name ?? 'Nothing'} ($${(dearest?.usd ?? 0).toFixed(2)})`
      : `The database: ${String(Math.round(peakQps))} queries a second at peak needs more than ${tier.id}`,
  };
}

export function buildScaleForecast(
  mauTiers: readonly number[] = FORECAST_MAU_TIERS,
  production: ProductionUsage = MEASURED_PRODUCTION_WEEK
): readonly ScaleForecastRow[] {
  const expected = scenarioValues('expected');
  return mauTiers.map((mau) => forecastAt(mau, expected, production));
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
