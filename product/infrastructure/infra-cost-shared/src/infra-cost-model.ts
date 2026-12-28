import { assert } from '@platform/assert-shared/singleton';

export const COST_MODEL_VERSION = '2026-12-v8';

export type PlanetScaleTierId =
  | 'PS_DEV_AWS_ARM'
  | 'PS_10'
  | 'PS_20'
  | 'PS_40'
  | 'PS_80'
  | 'PS_160';

export type PlanetScaleTierSpec = {
  readonly id: PlanetScaleTierId;
  readonly label: string;
  readonly monthlyFixedUsd: number;
  readonly includedStorageGb: number;
  readonly maxSustainedQps: number;
  readonly maxConnections: number;
};

export const PLANETSCALE_TIERS: Record<PlanetScaleTierId, PlanetScaleTierSpec> =
  {
    PS_DEV_AWS_ARM: {
      id: 'PS_DEV_AWS_ARM',
      label: 'PlanetScale Postgres Dev ARM (Production Baseline)',
      monthlyFixedUsd: 5.0,
      includedStorageGb: 10,
      maxSustainedQps: 360,
      maxConnections: 10,
    },
    PS_10: {
      id: 'PS_10',
      label: 'PlanetScale Postgres PS-10 HA',
      monthlyFixedUsd: 30.0,
      includedStorageGb: 10,
      maxSustainedQps: 950,
      maxConnections: 100,
    },
    PS_20: {
      id: 'PS_20',
      label: 'PlanetScale Postgres PS-20 HA',
      monthlyFixedUsd: 50.0,
      includedStorageGb: 10,
      maxSustainedQps: 1_900,
      maxConnections: 100,
    },
    PS_40: {
      id: 'PS_40',
      label: 'PlanetScale Postgres PS-40 HA',
      monthlyFixedUsd: 83.0,
      includedStorageGb: 10,
      maxSustainedQps: 3_800,
      maxConnections: 300,
    },
    PS_80: {
      id: 'PS_80',
      label: 'PlanetScale Postgres PS-80 HA',
      monthlyFixedUsd: 148.0,
      includedStorageGb: 10,
      maxSustainedQps: 7_600,
      maxConnections: 600,
    },
    PS_160: {
      id: 'PS_160',
      label: 'PlanetScale Postgres PS-160 HA',
      monthlyFixedUsd: 286.0,
      includedStorageGb: 10,
      maxSustainedQps: 15_200,
      maxConnections: 1_200,
    },
  };

export const PROVIDER_PRICING = {
  version: COST_MODEL_VERSION,
  cloudflare: {
    workersPaidFixedUsd: 5.0,
    workersIncludedRequests: 10_000_000,
    workersOveragePerMillionRequestsUsd: 0.3,
    workersIncludedCpuMs: 30_000_000,
    workersOveragePerMillionCpuMsUsd: 0.02,
    doIncludedRequests: 1_000_000,
    doOveragePerMillionRequestsUsd: 0.15,
    doWebSocketMessagesPerBillableRequest: 20,
    doIncludedGbSeconds: 400_000,
    doOveragePerMillionGbSecondsUsd: 12.5,
    doMemoryGbPerInstance: 0.125,
    doKvIncludedReads: 25_000_000_000,
    doKvOveragePerMillionReadsUsd: 0.001,
    doKvIncludedWrites: 50_000_000,
    doKvOveragePerMillionWritesUsd: 1.0,
    doKvIncludedDeletes: 50_000_000,
    doKvOveragePerMillionDeletesUsd: 1.0,
    doStorageIncludedGb: 5,
    doStorageOveragePerGbMonthUsd: 0.2,
    r2IncludedStorageGb: 10,
    r2StorageOveragePerGbMonthUsd: 0.015,
    r2IncludedClassAOps: 1_000_000,
    r2ClassAOveragePerMillionUsd: 4.5,
    r2IncludedClassBOps: 10_000_000,
    r2ClassBOveragePerMillionUsd: 0.36,
  },
  planetscale: {
    storageOveragePerGbMonthUsd: 0.25,
  },
  observability: {
    includedTracesAndLogsGb: 50,
    overagePerGbUsd: 0.25,
  },
} as const;

export type WorkloadResourceUsage = {
  readonly workerInvocations: number;
  readonly workerCpuMs: number;
  readonly doRequests: number;
  readonly doWebSocketMessages: number;
  readonly doActiveMs: number;
  readonly doKvReads: number;
  readonly doKvWrites: number;
  readonly doKvDeletes: number;
  readonly planetScaleQueries: number;
  readonly planetScaleWrites: number;
  readonly networkMessages: number;
  readonly networkBytes: number;
  readonly observabilityBytes: number;
  readonly r2ClassAOps?: number;
  readonly r2ClassBOps?: number;
};

export type VariableCostBreakdownUsd = {
  readonly workerInvocationsUsd: number;
  readonly workerCpuUsd: number;
  readonly doRequestsUsd: number;
  readonly doDurationUsd: number;
  readonly doStorageOpsUsd: number;
  readonly r2OpsUsd: number;
  readonly observabilityUsd: number;
  readonly totalVariableUsd: number;
};

function doActiveMsToGbSeconds(activeMs: number): number {
  return (activeMs / 1_000) * PROVIDER_PRICING.cloudflare.doMemoryGbPerInstance;
}

export function estimateVariableUnitCost(
  usage: WorkloadResourceUsage
): VariableCostBreakdownUsd {
  const cf = PROVIDER_PRICING.cloudflare;
  assert.positive(
    cf.doWebSocketMessagesPerBillableRequest,
    'doWebSocketMessagesPerBillableRequest must be positive'
  );
  const workerInvocationsUsd =
    (usage.workerInvocations / 1_000_000) *
    cf.workersOveragePerMillionRequestsUsd;
  const workerCpuUsd =
    (usage.workerCpuMs / 1_000_000) * cf.workersOveragePerMillionCpuMsUsd;
  const billableDoRequests =
    usage.doRequests +
    usage.doWebSocketMessages / cf.doWebSocketMessagesPerBillableRequest;
  const doRequestsUsd =
    (billableDoRequests / 1_000_000) * cf.doOveragePerMillionRequestsUsd;
  const doDurationUsd =
    (doActiveMsToGbSeconds(usage.doActiveMs) / 1_000_000) *
    cf.doOveragePerMillionGbSecondsUsd;
  const doStorageOpsUsd =
    (usage.doKvReads / 1_000_000) * cf.doKvOveragePerMillionReadsUsd +
    (usage.doKvWrites / 1_000_000) * cf.doKvOveragePerMillionWritesUsd +
    (usage.doKvDeletes / 1_000_000) * cf.doKvOveragePerMillionDeletesUsd;
  const r2OpsUsd =
    ((usage.r2ClassAOps ?? 0) / 1_000_000) * cf.r2ClassAOveragePerMillionUsd +
    ((usage.r2ClassBOps ?? 0) / 1_000_000) * cf.r2ClassBOveragePerMillionUsd;
  const observabilityUsd =
    (usage.observabilityBytes / 1_000_000_000) *
    PROVIDER_PRICING.observability.overagePerGbUsd;
  const totalVariableUsd =
    workerInvocationsUsd +
    workerCpuUsd +
    doRequestsUsd +
    doDurationUsd +
    doStorageOpsUsd +
    r2OpsUsd +
    observabilityUsd;
  return {
    workerInvocationsUsd,
    workerCpuUsd,
    doRequestsUsd,
    doDurationUsd,
    doStorageOpsUsd,
    r2OpsUsd,
    observabilityUsd,
    totalVariableUsd,
  };
}

export type MonthlyInfrastructureCost = {
  readonly planetScaleTier: PlanetScaleTierId;
  readonly fixedCostUsd: number;
  readonly variableOverageUsd: number;
  readonly totalMonthlyUsd: number;
  readonly breakdown: {
    readonly cloudflareFixedUsd: number;
    readonly planetScaleFixedUsd: number;
    readonly workersOverageUsd: number;
    readonly doRequestsOverageUsd: number;
    readonly doDurationOverageUsd: number;
    readonly doStorageOverageUsd: number;
    readonly r2OverageUsd: number;
    readonly planetScaleStorageOverageUsd: number;
    readonly observabilityOverageUsd: number;
  };
};

type MonthlyCostInput = {
  readonly usage: WorkloadResourceUsage;
  readonly planetScaleTier: PlanetScaleTierId;
  readonly planetScaleStorageGb: number;
  readonly doStorageGb: number;
  readonly r2StorageGb: number;
};

function overage(actual: number, included: number): number {
  return Math.max(0, actual - included);
}

function cloudflareOverageUsd(input: MonthlyCostInput) {
  const cf = PROVIDER_PRICING.cloudflare;
  assert.positive(
    cf.doWebSocketMessagesPerBillableRequest,
    'doWebSocketMessagesPerBillableRequest must be positive'
  );
  const workersOverageUsd =
    (overage(input.usage.workerInvocations, cf.workersIncludedRequests) /
      1_000_000) *
      cf.workersOveragePerMillionRequestsUsd +
    (overage(input.usage.workerCpuMs, cf.workersIncludedCpuMs) / 1_000_000) *
      cf.workersOveragePerMillionCpuMsUsd;
  const billableDoRequests =
    input.usage.doRequests +
    input.usage.doWebSocketMessages / cf.doWebSocketMessagesPerBillableRequest;
  const doRequestsOverageUsd =
    (overage(billableDoRequests, cf.doIncludedRequests) / 1_000_000) *
    cf.doOveragePerMillionRequestsUsd;
  const doDurationOverageUsd =
    (overage(
      doActiveMsToGbSeconds(input.usage.doActiveMs),
      cf.doIncludedGbSeconds
    ) /
      1_000_000) *
    cf.doOveragePerMillionGbSecondsUsd;
  const doStorageOverageUsd =
    (overage(input.usage.doKvReads, cf.doKvIncludedReads) / 1_000_000) *
      cf.doKvOveragePerMillionReadsUsd +
    (overage(input.usage.doKvWrites, cf.doKvIncludedWrites) / 1_000_000) *
      cf.doKvOveragePerMillionWritesUsd +
    (overage(input.usage.doKvDeletes, cf.doKvIncludedDeletes) / 1_000_000) *
      cf.doKvOveragePerMillionDeletesUsd +
    overage(input.doStorageGb, cf.doStorageIncludedGb) *
      cf.doStorageOveragePerGbMonthUsd;
  const r2OverageUsd =
    overage(input.r2StorageGb, cf.r2IncludedStorageGb) *
      cf.r2StorageOveragePerGbMonthUsd +
    (overage(input.usage.r2ClassAOps ?? 0, cf.r2IncludedClassAOps) /
      1_000_000) *
      cf.r2ClassAOveragePerMillionUsd +
    (overage(input.usage.r2ClassBOps ?? 0, cf.r2IncludedClassBOps) /
      1_000_000) *
      cf.r2ClassBOveragePerMillionUsd;
  return {
    workersOverageUsd,
    doRequestsOverageUsd,
    doDurationOverageUsd,
    doStorageOverageUsd,
    r2OverageUsd,
  };
}

export function estimateMonthlyInfrastructureCost(
  input: MonthlyCostInput
): MonthlyInfrastructureCost {
  const cf = PROVIDER_PRICING.cloudflare;
  const ps = PLANETSCALE_TIERS[input.planetScaleTier];
  const fixedCostUsd = cf.workersPaidFixedUsd + ps.monthlyFixedUsd;
  const cfVar = cloudflareOverageUsd(input);
  const planetScaleStorageOverageUsd =
    overage(input.planetScaleStorageGb, ps.includedStorageGb) *
    PROVIDER_PRICING.planetscale.storageOveragePerGbMonthUsd;
  const observabilityOverageUsd =
    overage(
      input.usage.observabilityBytes / 1_000_000_000,
      PROVIDER_PRICING.observability.includedTracesAndLogsGb
    ) * PROVIDER_PRICING.observability.overagePerGbUsd;
  const variableOverageUsd =
    cfVar.workersOverageUsd +
    cfVar.doRequestsOverageUsd +
    cfVar.doDurationOverageUsd +
    cfVar.doStorageOverageUsd +
    cfVar.r2OverageUsd +
    planetScaleStorageOverageUsd +
    observabilityOverageUsd;

  return {
    planetScaleTier: input.planetScaleTier,
    fixedCostUsd,
    variableOverageUsd,
    totalMonthlyUsd: fixedCostUsd + variableOverageUsd,
    breakdown: {
      cloudflareFixedUsd: cf.workersPaidFixedUsd,
      planetScaleFixedUsd: ps.monthlyFixedUsd,
      ...cfVar,
      planetScaleStorageOverageUsd,
      observabilityOverageUsd,
    },
  };
}

export function scaleUsage(
  usage: WorkloadResourceUsage,
  multiplier: number
): WorkloadResourceUsage {
  return {
    workerInvocations: usage.workerInvocations * multiplier,
    workerCpuMs: usage.workerCpuMs * multiplier,
    doRequests: usage.doRequests * multiplier,
    doWebSocketMessages: usage.doWebSocketMessages * multiplier,
    doActiveMs: usage.doActiveMs * multiplier,
    doKvReads: usage.doKvReads * multiplier,
    doKvWrites: usage.doKvWrites * multiplier,
    doKvDeletes: usage.doKvDeletes * multiplier,
    planetScaleQueries: usage.planetScaleQueries * multiplier,
    planetScaleWrites: usage.planetScaleWrites * multiplier,
    networkMessages: usage.networkMessages * multiplier,
    networkBytes: usage.networkBytes * multiplier,
    observabilityBytes: usage.observabilityBytes * multiplier,
    r2ClassAOps: (usage.r2ClassAOps ?? 0) * multiplier,
    r2ClassBOps: (usage.r2ClassBOps ?? 0) * multiplier,
  };
}

export function sumUsage(
  items: readonly WorkloadResourceUsage[]
): WorkloadResourceUsage {
  const zero: WorkloadResourceUsage = {
    workerInvocations: 0,
    workerCpuMs: 0,
    doRequests: 0,
    doWebSocketMessages: 0,
    doActiveMs: 0,
    doKvReads: 0,
    doKvWrites: 0,
    doKvDeletes: 0,
    planetScaleQueries: 0,
    planetScaleWrites: 0,
    networkMessages: 0,
    networkBytes: 0,
    observabilityBytes: 0,
    r2ClassAOps: 0,
    r2ClassBOps: 0,
  };
  return items.reduce<WorkloadResourceUsage>(
    (acc, item) => ({
      workerInvocations: acc.workerInvocations + item.workerInvocations,
      workerCpuMs: acc.workerCpuMs + item.workerCpuMs,
      doRequests: acc.doRequests + item.doRequests,
      doWebSocketMessages: acc.doWebSocketMessages + item.doWebSocketMessages,
      doActiveMs: acc.doActiveMs + item.doActiveMs,
      doKvReads: acc.doKvReads + item.doKvReads,
      doKvWrites: acc.doKvWrites + item.doKvWrites,
      doKvDeletes: acc.doKvDeletes + item.doKvDeletes,
      planetScaleQueries: acc.planetScaleQueries + item.planetScaleQueries,
      planetScaleWrites: acc.planetScaleWrites + item.planetScaleWrites,
      networkMessages: acc.networkMessages + item.networkMessages,
      networkBytes: acc.networkBytes + item.networkBytes,
      observabilityBytes: acc.observabilityBytes + item.observabilityBytes,
      r2ClassAOps: (acc.r2ClassAOps ?? 0) + (item.r2ClassAOps ?? 0),
      r2ClassBOps: (acc.r2ClassBOps ?? 0) + (item.r2ClassBOps ?? 0),
    }),
    zero
  );
}
