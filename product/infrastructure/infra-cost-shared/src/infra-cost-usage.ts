import { assert } from '@platform/assert-shared/singleton';
import {
  type MonthlyUsage,
  monthlyBill,
  NO_USAGE,
  type PlanetScaleTierId,
} from './infra-cost-model';

const DAYS_PER_MONTH = 30;
const BYTES_PER_GB = 1_000_000_000;
const QUIET_MONTH_REQUESTS = 3_000_000;

export const MEASURED_COST_DAYS = 7;
export const PRODUCTION_DATABASE_TIER: PlanetScaleTierId = 'PS_DEV_AWS_ARM';
export const PRODUCTION_DATABASE_CONNECTIONS = 10;

export const MEASURED_COST_LIMITS = {
  monthlyOverageUsd: 1,
  usdPerMillionFurtherRequests: 2.3,
  busiestObjectAwakeShare: 0.25,
  databaseBusyShare: 0.5,
} as const;

const MEASURED_CPU_LIMITS = {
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

type MeasuredCpu = Readonly<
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

type MeasuredCostCheck = {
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

export function overageAllowedUsd(monthlyRequests: number): number {
  assert.ok(monthlyRequests >= 0, 'a month has no negative requests');
  const further = Math.max(0, monthlyRequests - QUIET_MONTH_REQUESTS);
  return (
    MEASURED_COST_LIMITS.monthlyOverageUsd +
    (further / 1_000_000) * MEASURED_COST_LIMITS.usdPerMillionFurtherRequests
  );
}

function databaseBusyShare(busyMs: number): number {
  const availableMs = 60_000 * PRODUCTION_DATABASE_CONNECTIONS;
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
  month: MonthlyUsage,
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
      overageAllowedUsd(month.workerRequests)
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

function monthlyUsage(usage: MeasuredUsage): MonthlyUsage {
  const monthly = (total: number) =>
    usage.days === 0 ? 0 : (total / usage.days) * DAYS_PER_MONTH;
  return {
    ...NO_USAGE,
    workerRequests: monthly(usage.workerRequests),
    workerCpuMs: monthly(usage.workerCpuMs),
    objectRequests: monthly(usage.objectRequests),
    objectGbSeconds: monthly(usage.objectGbSeconds),
    objectRowsRead: monthly(usage.objectRowsRead),
    objectRowsWritten: monthly(usage.objectRowsWritten),
    objectStoredGb: usage.objectStoredBytes / BYTES_PER_GB,
    fileWrites: monthly(usage.r2ClassAOps),
    fileReads: monthly(usage.r2ClassBOps),
    filesStoredGb: usage.r2StoredBytes / BYTES_PER_GB,
  };
}

export function judgeMeasuredCost(usage: MeasuredUsage): MeasuredCost {
  const { cpu, ...totals } = usage;
  assertMeasured(totals);
  assertMeasured(cpu.player);
  assertMeasured(cpu.round);
  assertMeasured(cpu.cron);
  const month = monthlyUsage(usage);
  const bill = monthlyBill(month, PRODUCTION_DATABASE_TIER);
  const checks = measuredChecks(usage, month, bill.meteredUsd);
  return {
    passed: checks.every((check) => check.passed),
    fixedUsd: bill.plansUsd,
    overageUsd: bill.meteredUsd,
    checks,
  };
}
