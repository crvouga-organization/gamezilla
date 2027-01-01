import { expect, test } from 'bun:test';
import {
  type CpuPerInvocation,
  HOURLY_COST_LIMITS,
  HOURS_PER_MONTH,
  type HourlyUsage,
  judgeHourlyCost,
  judgeMeasuredCost,
  judgePlanetScaleCost,
  MEASURED_COST_DAYS,
  type MeasuredUsage,
  PLANETSCALE_COST_LIMITS,
  PLANETSCALE_MONTHLY_SPEND_LIMIT_USD,
} from '@product/infra-cost-shared/infra-cost-usage';

const quiet: MeasuredUsage = {
  days: MEASURED_COST_DAYS,
  workerRequests: 350_000,
  workerCpuMs: 5_000_000,
  objectRequests: 100_000,
  objectGbSeconds: 5_000,
  objectRowsRead: 1_000_000,
  objectRowsWritten: 200_000,
  objectStoredBytes: 900_000_000,
  busiestObjectAwakeShare: 0.02,
  databaseBusiestMinuteMs: 45_000,
  r2ClassAOps: 100_000,
  r2ClassBOps: 200_000,
  r2StoredBytes: 8_000_000_000,
  cpu: {
    player: { invocations: 52_542, meanMs: 20.2, p90Ms: 55.6, p99Ms: 159.6 },
    round: { invocations: 1_440, meanMs: 110, p90Ms: 185, p99Ms: 290 },
    cron: { invocations: 1_423, meanMs: 0.2, p90Ms: 0.46, p99Ms: 0.71 },
  },
};

const failing = (usage: MeasuredUsage) =>
  judgeMeasuredCost(usage)
    .checks.filter((check) => !check.passed)
    .map((check) => check.name);

test('usage inside every allowance costs only the fixed plans', () => {
  const cost = judgeMeasuredCost(quiet);
  expect(cost.passed).toBe(true);
  expect(cost.overageUsd).toBe(0);
  expect(cost.fixedUsd).toBe(10);
});

test('an object that never sleeps fails even while its duration is still free', () => {
  const usage = {
    ...quiet,
    objectGbSeconds: 11_000 * MEASURED_COST_DAYS,
    busiestObjectAwakeShare: 0.98,
  };
  expect(judgeMeasuredCost(usage).overageUsd).toBe(0);
  expect(failing(usage)).toEqual([
    'share of the last day the busiest Durable Object stayed awake',
  ]);
});

test('a growing audience may cost more, but not more per request', () => {
  const busy = { ...quiet, workerRequests: 4_000_000 };
  const growing = {
    ...busy,
    workerCpuMs: 60_000_000,
    objectRequests: 6_000_000,
  };
  const { overageUsd, passed } = judgeMeasuredCost(growing);
  expect(overageUsd).toBeGreaterThan(5);
  expect(passed).toBe(true);
  expect(failing({ ...growing, objectRequests: 60_000_000 })).toEqual([
    'projected monthly overage (USD)',
  ]);
  expect(failing({ ...growing, workerRequests: 700_000 })).toEqual([
    'projected monthly overage (USD)',
  ]);
});

test('CPU use that would be billed next month fails', () => {
  expect(failing({ ...quiet, workerCpuMs: 4_000_000 * 7 })).toEqual([
    'projected monthly overage (USD)',
  ]);
});

test('an archive that keeps growing fails before it becomes expensive', () => {
  expect(failing({ ...quiet, r2StoredBytes: 100_000_000_000 })).toEqual([
    'projected monthly overage (USD)',
  ]);
});

test('a database near its connection limit fails before it needs a bigger plan', () => {
  expect(failing({ ...quiet, databaseBusiestMinuteMs: 300_000 })).toEqual([]);
  expect(failing({ ...quiet, databaseBusiestMinuteMs: 300_001 })).toEqual([
    'share of database connections busy in the busiest minute',
  ]);
});

test('missing evidence is a failure, not a cheap day', () => {
  const name = 'days of production usage measured';
  expect(failing({ ...quiet, days: 6 })).toEqual([name]);
  expect(failing({ ...quiet, days: 0, workerRequests: 0 })).toEqual([name]);
});

test('a reading that is not a number is refused', () => {
  expect(() => judgeMeasuredCost({ ...quiet, workerCpuMs: NaN })).toThrow(
    'workerCpuMs'
  );
});

const SLOW_DECEMBER_DAYS = [
  {
    day: 14,
    cpu: { invocations: 16_738, meanMs: 93.3, p90Ms: 245.4, p99Ms: 733.5 },
  },
  {
    day: 15,
    cpu: { invocations: 38_730, meanMs: 54.2, p90Ms: 185.9, p99Ms: 542.5 },
  },
  {
    day: 16,
    cpu: { invocations: 65_474, meanMs: 34, p90Ms: 83.8, p99Ms: 433.2 },
  },
  {
    day: 17,
    cpu: { invocations: 69_325, meanMs: 55.4, p90Ms: 196.8, p99Ms: 478 },
  },
  {
    day: 18,
    cpu: { invocations: 53_962, meanMs: 47.8, p90Ms: 179.2, p99Ms: 456 },
  },
];
const GOOD_DECEMBER_DAYS = [
  {
    day: 19,
    cpu: { invocations: 34_978, meanMs: 22.9, p90Ms: 65.7, p99Ms: 204.9 },
  },
  {
    day: 20,
    cpu: { invocations: 7904, meanMs: 18.2, p90Ms: 46.4, p99Ms: 161.9 },
  },
  {
    day: 21,
    cpu: { invocations: 52_542, meanMs: 20.2, p90Ms: 55.6, p99Ms: 159.6 },
  },
];

const playerFailures = (player: CpuPerInvocation) =>
  failing({ ...quiet, cpu: { ...quiet.cpu, player } });

test.each(SLOW_DECEMBER_DAYS)(
  'the CPU production used on December $day fails every request limit',
  ({ cpu }) => {
    expect(playerFailures(cpu)).toEqual([
      'mean CPU per request (ms)',
      'p90 CPU per request (ms)',
      'p99 CPU per request (ms)',
    ]);
  }
);

test.each(GOOD_DECEMBER_DAYS)(
  'the CPU production used on December $day passes, busy or quiet',
  ({ cpu }) => {
    expect(playerFailures(cpu)).toEqual([]);
  }
);

const NO_CPU: CpuPerInvocation = {
  invocations: 0,
  meanMs: 0,
  p90Ms: 0,
  p99Ms: 0,
};

test('a day without CPU readings fails instead of looking free', () => {
  const cpu = { player: NO_CPU, round: NO_CPU, cron: NO_CPU };
  expect(failing({ ...quiet, cpu })).toEqual([
    'request count on the last day (at least)',
    'background round count on the last day (at least)',
    'cron trigger count on the last day (at least)',
  ]);
});

test('a slow tail fails even when the average looks healthy', () => {
  const player = { ...quiet.cpu.player, p99Ms: 226 };
  expect(failing({ ...quiet, cpu: { ...quiet.cpu, player } })).toEqual([
    'p99 CPU per request (ms)',
  ]);
});

test('a costlier background round fails on its own, not hidden among requests', () => {
  const round = { ...quiet.cpu.round, meanMs: 126 };
  expect(failing({ ...quiet, cpu: { ...quiet.cpu, round } })).toEqual([
    'mean CPU per background round (ms)',
  ]);
});

const quietHour: HourlyUsage = {
  workerRequests: 2_800,
  workerCpuMs: 52_000,
  objectRequests: 3_200,
  objectGbSeconds: 190,
  objectRowsRead: 1_500,
  objectRowsWritten: 1_800,
  busiestObjectAwakeShare: 0.05,
  databaseBusiestMinuteMs: 45_000,
  r2ClassAOps: 1_250,
  r2ClassBOps: 8_000,
};

const zeroHour: HourlyUsage = {
  workerRequests: 0,
  workerCpuMs: 0,
  objectRequests: 0,
  objectGbSeconds: 0,
  objectRowsRead: 0,
  objectRowsWritten: 0,
  busiestObjectAwakeShare: 0,
  databaseBusiestMinuteMs: 0,
  r2ClassAOps: 0,
  r2ClassBOps: 0,
};

const failingHourly = (usage: HourlyUsage, limits = HOURLY_COST_LIMITS) =>
  judgeHourlyCost(usage, limits)
    .checks.filter((check) => !check.passed)
    .map((check) => check.name);

test('a quiet hour and a zero-traffic hour pass hourly cost limits', () => {
  const normal = judgeHourlyCost(quietHour);
  expect(normal.passed).toBe(true);
  expect(normal.projectedMonthlyOverageUsd).toBeLessThan(1);
  expect(normal.hourlyOverageRunRateUsd).toBeCloseTo(
    normal.projectedMonthlyOverageUsd / HOURS_PER_MONTH,
    9
  );
  const empty = judgeHourlyCost(zeroHour);
  expect(empty.passed).toBe(true);
  expect(empty.projectedMonthlyOverageUsd).toBe(0);
  expect(empty.hourlyOverageRunRateUsd).toBe(0);
});

test('a normal 4x peak hour stays within hourly spike limits', () => {
  expect(
    failingHourly({
      ...quietHour,
      workerRequests: quietHour.workerRequests * 4,
      workerCpuMs: quietHour.workerCpuMs * 4,
      objectRequests: quietHour.objectRequests * 4,
      objectGbSeconds: quietHour.objectGbSeconds * 4,
      objectRowsRead: quietHour.objectRowsRead * 4,
      objectRowsWritten: quietHour.objectRowsWritten * 4,
      busiestObjectAwakeShare: 0.25,
      r2ClassAOps: quietHour.r2ClassAOps * 4,
      r2ClassBOps: quietHour.r2ClassBOps * 4,
    })
  ).toEqual([]);
});

test('an individual hourly spike fails its own threshold', () => {
  expect(failingHourly({ ...zeroHour, workerRequests: 50_001 })).toEqual([
    'Worker requests in the hour',
  ]);
  expect(failingHourly({ ...zeroHour, workerCpuMs: 1_000_001 })).toEqual([
    'Worker CPU in the hour (ms)',
  ]);
  expect(failingHourly({ ...zeroHour, objectRequests: 50_001 })).toEqual([
    'Durable Object requests in the hour',
  ]);
  expect(failingHourly({ ...zeroHour, objectGbSeconds: 5_001 })).toEqual([
    'Durable Object active duration in the hour (GB-s)',
  ]);
  expect(failingHourly({ ...zeroHour, objectRowsRead: 10_000_001 })).toEqual([
    'Durable Object rows read in the hour',
  ]);
  expect(failingHourly({ ...zeroHour, objectRowsWritten: 100_001 })).toEqual([
    'Durable Object rows written in the hour',
  ]);
  expect(failingHourly({ ...zeroHour, busiestObjectAwakeShare: 0.51 })).toEqual(
    ['share of the hour the busiest Durable Object stayed awake']
  );
  expect(
    failingHourly({ ...zeroHour, databaseBusiestMinuteMs: 300_001 })
  ).toEqual(['share of database connections busy in the busiest minute']);
  expect(failingHourly({ ...zeroHour, r2ClassAOps: 10_001 })).toEqual([
    'R2 Class A operations in the hour',
  ]);
  expect(failingHourly({ ...zeroHour, r2ClassBOps: 100_001 })).toEqual([
    'R2 Class B operations in the hour',
  ]);
});

test('a multi-meter retry storm breaches projected overage run-rate', () => {
  expect(
    failingHourly({
      ...zeroHour,
      workerRequests: 25_000,
      workerCpuMs: 500_000,
      objectRequests: 25_000,
      objectGbSeconds: 2_500,
      objectRowsWritten: 50_000,
      r2ClassAOps: 5_000,
      r2ClassBOps: 50_000,
    })
  ).toEqual(['projected monthly overage run-rate (USD)']);
});

test('hourly cost checks accept custom limits and exact boundaries', () => {
  expect(
    failingHourly(
      { ...zeroHour, workerRequests: 100, r2ClassAOps: 10 },
      { ...HOURLY_COST_LIMITS, workerRequests: 100, r2ClassAOps: 10 }
    )
  ).toEqual([]);
  expect(
    failingHourly(
      { ...zeroHour, workerRequests: 101 },
      { ...HOURLY_COST_LIMITS, workerRequests: 100 }
    )
  ).toEqual(['Worker requests in the hour']);
});

test('invalid hourly usage or limits are refused', () => {
  expect(() => judgeHourlyCost({ ...quietHour, r2ClassAOps: NaN })).toThrow(
    'r2ClassAOps'
  );
  expect(() => judgeHourlyCost({ ...quietHour, workerRequests: -1 })).toThrow(
    'workerRequests'
  );
  expect(() =>
    judgeHourlyCost(quietHour, { ...HOURLY_COST_LIMITS, r2ClassBOps: -1 })
  ).toThrow('r2ClassBOps');
  expect(() =>
    judgeHourlyCost(quietHour, {
      ...HOURLY_COST_LIMITS,
      busiestObjectAwakeShare: 1.1,
    })
  ).toThrow('busiestObjectAwakeShare');
  expect(() =>
    judgeHourlyCost(quietHour, {
      ...HOURLY_COST_LIMITS,
      databaseBusyShare: 1.1,
    })
  ).toThrow('databaseBusyShare');
});

test('PlanetScale monthly cost checks enforce spend limit and zero overdue invoices', () => {
  const zero = judgePlanetScaleCost({
    currentPeriodSpendUsd: 0,
    unpaidSpendUsd: 0,
    overdueInvoiceCount: 0,
    invoiceCount: 0,
  });
  expect(zero.passed).toBe(true);

  const exact = judgePlanetScaleCost({
    currentPeriodSpendUsd: PLANETSCALE_MONTHLY_SPEND_LIMIT_USD,
    unpaidSpendUsd: PLANETSCALE_MONTHLY_SPEND_LIMIT_USD,
    overdueInvoiceCount: 0,
    invoiceCount: 1,
  });
  expect(exact.passed).toBe(true);

  const over = judgePlanetScaleCost({
    currentPeriodSpendUsd: PLANETSCALE_MONTHLY_SPEND_LIMIT_USD + 0.01,
    unpaidSpendUsd: 5,
    overdueInvoiceCount: 0,
    invoiceCount: 1,
  });
  expect(
    over.checks.filter((check) => !check.passed).map((c) => c.name)
  ).toEqual(['PlanetScale current-period invoice spend (USD)']);

  const unpaidOver = judgePlanetScaleCost({
    currentPeriodSpendUsd: 0,
    unpaidSpendUsd: PLANETSCALE_MONTHLY_SPEND_LIMIT_USD + 1,
    overdueInvoiceCount: 0,
    invoiceCount: 1,
  });
  expect(
    unpaidOver.checks.filter((check) => !check.passed).map((c) => c.name)
  ).toEqual(['PlanetScale unpaid invoice spend (USD)']);

  const overdue = judgePlanetScaleCost({
    currentPeriodSpendUsd: 5,
    unpaidSpendUsd: 5,
    overdueInvoiceCount: 1,
    invoiceCount: 1,
  });
  expect(
    overdue.checks.filter((check) => !check.passed).map((c) => c.name)
  ).toEqual(['PlanetScale overdue invoices']);

  expect(
    judgePlanetScaleCost(
      {
        currentPeriodSpendUsd: 10,
        unpaidSpendUsd: 10,
        overdueInvoiceCount: 0,
        invoiceCount: 1,
      },
      { ...PLANETSCALE_COST_LIMITS, monthlySpendUsd: 9 }
    ).passed
  ).toBe(false);
});

test('invalid PlanetScale billing usage or limits are refused', () => {
  expect(() =>
    judgePlanetScaleCost({
      currentPeriodSpendUsd: NaN,
      unpaidSpendUsd: 0,
      overdueInvoiceCount: 0,
      invoiceCount: 0,
    })
  ).toThrow('currentPeriodSpendUsd');
  expect(() =>
    judgePlanetScaleCost({
      currentPeriodSpendUsd: 0,
      unpaidSpendUsd: 0,
      overdueInvoiceCount: 0.5,
      invoiceCount: 1,
    })
  ).toThrow('overdueInvoiceCount');
  expect(() =>
    judgePlanetScaleCost(
      {
        currentPeriodSpendUsd: 0,
        unpaidSpendUsd: 0,
        overdueInvoiceCount: 0,
        invoiceCount: 0,
      },
      { ...PLANETSCALE_COST_LIMITS, monthlySpendUsd: -1 }
    )
  ).toThrow('monthlySpendUsd');
  expect(() =>
    judgePlanetScaleCost(
      {
        currentPeriodSpendUsd: 0,
        unpaidSpendUsd: 0,
        overdueInvoiceCount: 0,
        invoiceCount: 0,
      },
      { ...PLANETSCALE_COST_LIMITS, maxOverdueInvoices: 0.5 }
    )
  ).toThrow('maxOverdueInvoices');
});
