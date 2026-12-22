import { expect, test } from 'bun:test';
import {
  judgeMeasuredCost,
  MEASURED_COST_DAYS,
  type MeasuredUsage,
} from '@libs/infra-cost-shared-ts/infra-cost-usage';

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
