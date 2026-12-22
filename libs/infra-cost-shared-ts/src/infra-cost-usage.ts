import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  estimateMonthlyInfrastructureCost,
  PLANETSCALE_TIERS,
  type PlanetScaleTierId,
  PROVIDER_PRICING,
} from './infra-cost-model';

const DAYS_PER_MONTH = 30;
const BYTES_PER_GB = 1_000_000_000;

export const MEASURED_COST_DAYS = 7;
export const PRODUCTION_DATABASE_TIER: PlanetScaleTierId = 'PS_DEV_AWS_ARM';

export const MEASURED_COST_LIMITS = {
  monthlyOverageUsd: 1,
  busiestObjectAwakeShare: 0.25,
  databaseBusyShare: 0.5,
} as const;

export const MEASURED_CPU_LIMITS = {
  player: {
    name: 'request',
    minInvocations: 1,
    meanMs: 25,
    p90Ms: 75,
    p99Ms: 225,
  },
  round: {
    name: 'background round',
    minInvocations: 1_300,
    meanMs: 125,
    p90Ms: 200,
    p99Ms: 325,
  },
  cron: {
    name: 'cron trigger',
    minInvocations: 1_300,
    meanMs: 1,
    p90Ms: 1,
    p99Ms: 2,
  },
} as const;

export type CpuPerInvocation = {
  readonly invocations: number;
  readonly meanMs: number;
  readonly p90Ms: number;
  readonly p99Ms: number;
};

export type MeasuredCpu = Readonly<
  Record<keyof typeof MEASURED_CPU_LIMITS, CpuPerInvocation>
>;

export type MeasuredUsage = {
  readonly days: number;
  readonly workerRequests: number;
  readonly workerCpuMs: number;
  readonly objectRequests: number;
  readonly objectGbSeconds: number;
  readonly objectRowsRead: number;
  readonly objectRowsWritten: number;
  readonly objectStoredBytes: number;
  readonly busiestObjectAwakeShare: number;
  readonly databaseBusiestMinuteMs: number;
  readonly r2ClassAOps: number;
  readonly r2ClassBOps: number;
  readonly r2StoredBytes: number;
  readonly cpu: MeasuredCpu;
};

export type MeasuredCostCheck = {
  readonly name: string;
  readonly value: number;
  readonly limit: number;
  readonly passed: boolean;
};

export type MeasuredCost = {
  readonly passed: boolean;
  readonly fixedUsd: number;
  readonly overageUsd: number;
  readonly checks: readonly MeasuredCostCheck[];
};

function atMost(name: string, value: number, limit: number): MeasuredCostCheck {
  return { name, value, limit, passed: value <= limit };
}

function awakeMs(gbSeconds: number): number {
  const memoryGb = PROVIDER_PRICING.cloudflare.doMemoryGbPerInstance;
  assert.positive(memoryGb, 'Durable Object memory must be positive');
  return (gbSeconds / memoryGb) * 1_000;
}

function databaseBusyShare(busyMs: number): number {
  const availableMs =
    60_000 * PLANETSCALE_TIERS[PRODUCTION_DATABASE_TIER].maxConnections;
  assert.positive(availableMs, 'the database must accept connections');
  return busyMs / availableMs;
}

function cpuChecks(
  measured: CpuPerInvocation,
  limits: (typeof MEASURED_CPU_LIMITS)[keyof typeof MEASURED_CPU_LIMITS]
): readonly MeasuredCostCheck[] {
  const { name, minInvocations } = limits;
  return [
    {
      name: `${name} count on the last day (at least)`,
      value: measured.invocations,
      limit: minInvocations,
      passed: measured.invocations >= minInvocations,
    },
    atMost(`mean CPU per ${name} (ms)`, measured.meanMs, limits.meanMs),
    atMost(`p90 CPU per ${name} (ms)`, measured.p90Ms, limits.p90Ms),
    atMost(`p99 CPU per ${name} (ms)`, measured.p99Ms, limits.p99Ms),
  ];
}

function measuredChecks(
  usage: MeasuredUsage,
  overageUsd: number
): readonly MeasuredCostCheck[] {
  return [
    {
      name: 'days of production usage measured',
      value: usage.workerRequests > 0 ? usage.days : 0,
      limit: MEASURED_COST_DAYS,
      passed: usage.workerRequests > 0 && usage.days === MEASURED_COST_DAYS,
    },
    atMost(
      'projected monthly overage (USD)',
      overageUsd,
      MEASURED_COST_LIMITS.monthlyOverageUsd
    ),
    atMost(
      'share of the last day the busiest Durable Object stayed awake',
      usage.busiestObjectAwakeShare,
      MEASURED_COST_LIMITS.busiestObjectAwakeShare
    ),
    atMost(
      'share of database connections busy in the busiest minute',
      databaseBusyShare(usage.databaseBusiestMinuteMs),
      MEASURED_COST_LIMITS.databaseBusyShare
    ),
    ...cpuChecks(usage.cpu.player, MEASURED_CPU_LIMITS.player),
    ...cpuChecks(usage.cpu.round, MEASURED_CPU_LIMITS.round),
    ...cpuChecks(usage.cpu.cron, MEASURED_CPU_LIMITS.cron),
  ];
}

function assertMeasured(readings: Readonly<Record<string, number>>): void {
  for (const [name, value] of Object.entries(readings))
    assert.ok(
      Number.isFinite(value) && value >= 0,
      `measured usage ${name} must be a non-negative number`
    );
}

export function judgeMeasuredCost(usage: MeasuredUsage): MeasuredCost {
  const { cpu, ...totals } = usage;
  assertMeasured(totals);
  assertMeasured(cpu.player);
  assertMeasured(cpu.round);
  assertMeasured(cpu.cron);
  const monthly = (total: number) =>
    usage.days === 0 ? 0 : (total / usage.days) * DAYS_PER_MONTH;
  const cost = estimateMonthlyInfrastructureCost({
    planetScaleTier: PRODUCTION_DATABASE_TIER,
    planetScaleStorageGb: 0,
    doStorageGb: usage.objectStoredBytes / BYTES_PER_GB,
    r2StorageGb: usage.r2StoredBytes / BYTES_PER_GB,
    usage: {
      workerInvocations: monthly(usage.workerRequests),
      workerCpuMs: monthly(usage.workerCpuMs),
      doRequests: monthly(usage.objectRequests),
      doWebSocketMessages: 0,
      doActiveMs: awakeMs(monthly(usage.objectGbSeconds)),
      doKvReads: monthly(usage.objectRowsRead),
      doKvWrites: monthly(usage.objectRowsWritten),
      doKvDeletes: 0,
      planetScaleQueries: 0,
      planetScaleWrites: 0,
      networkMessages: 0,
      networkBytes: 0,
      observabilityBytes: 0,
      r2ClassAOps: monthly(usage.r2ClassAOps),
      r2ClassBOps: monthly(usage.r2ClassBOps),
    },
  });
  const checks = measuredChecks(usage, cost.variableOverageUsd);
  return {
    passed: checks.every((check) => check.passed),
    fixedUsd: cost.fixedCostUsd,
    overageUsd: cost.variableOverageUsd,
    checks,
  };
}
