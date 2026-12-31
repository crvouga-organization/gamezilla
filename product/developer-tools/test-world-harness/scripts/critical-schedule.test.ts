import { expect, test } from 'bun:test';
import {
  campaignWorkers,
  scheduleCoverage,
  workerBudget,
} from './critical-workers';

test('critical coverage respects a shared process and memory budget', async () => {
  const gib = 1024 ** 3;
  expect(workerBudget(4, 16 * gib)).toBe(4);
  expect(workerBudget(8, 12 * gib)).toBe(2);
  expect(workerBudget(1, gib)).toBe(1);
  expect(campaignWorkers(4, 16 * gib)).toBe(4);
  expect(campaignWorkers(16, 64 * gib)).toBe(4);
  expect(campaignWorkers(4, 4 * gib)).toBe(2);
  for (const bad of [0, -1, Infinity, 0.5])
    expect(() => workerBudget(bad, 16 * gib)).toThrow();
  for (const capacity of [1, 2, 3, 4, 8]) {
    for (const jobs of [1, 2, 4]) {
      let live = 0;
      let peak = 0;
      const task = async (width: number) => {
        live += width;
        peak = Math.max(peak, live);
        await Promise.resolve();
        live -= width;
        return width;
      };
      const runs = await scheduleCoverage(jobs, task, task, capacity);
      expect(runs.map((item) => item.status)).toEqual([
        'fulfilled',
        'fulfilled',
      ]);
      expect(peak).toBe(Math.min(jobs + 2, capacity));
      expect(live).toBe(0);
      peak = 0;
      await scheduleCoverage(jobs, task, undefined, capacity);
      expect(peak).toBe(Math.min(jobs, capacity));
    }
  }
});

// regression: nightly-coverage-runs-one-suite-at-a-time
test('one test at a time inside a suite still lets several suites run side by side', async () => {
  const limit = process.env['VERIFY_TEST_CONCURRENCY'];
  process.env['VERIFY_TEST_CONCURRENCY'] = '1';
  try {
    expect(workerBudget(4, 16 * 1024 ** 3)).toBe(4);
    const [suites] = await scheduleCoverage(
      3,
      (width) => Promise.resolve(width),
      undefined
    );
    expect(suites).toEqual({
      status: 'fulfilled',
      value: Math.min(3, workerBudget()),
    });
  } finally {
    if (limit === undefined) delete process.env['VERIFY_TEST_CONCURRENCY'];
    else process.env['VERIFY_TEST_CONCURRENCY'] = limit;
  }
});
