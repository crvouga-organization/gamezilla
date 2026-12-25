import { expect, test } from 'bun:test';
import {
  CRASH_MOMENTS,
  durableStep,
  recordDurableBoundaries,
  runCrashPoint,
} from '@platform/sync-engine-harness/durable-crash-sweep';

const SEED = 1;

test.each([
  [2445, 0, 'beforeCommit'],
  [5068, 3, 'afterCommit'],
  [5068, 0, 'beforeCommit'],
] as const)(
  'a crash while settling seed %i, %i boundaries before the last, %s restarts the device',
  async (seed, beforeLast, when) => {
    const at = (await recordDurableBoundaries(seed)).length - beforeLast;
    const result = await runCrashPoint(seed, at, when);
    expect(result.verdict?.crash?.boundary.index).toBe(at);
    expect(result.verdict?.crash?.when).toBe(when);
    expect(result.verdict?.agrees).toBe(true);
    expect(result.violations).toEqual([]);
  }
);

test('the script crosses every durable step of the client sync path', async () => {
  const steps = new Set((await recordDurableBoundaries(SEED)).map(durableStep));
  expect([...steps].sort()).toEqual([
    'local schema reconcile, migration or cache wipe',
    'push checkpoint',
    'pushed row applied',
    'scope bookkeeping',
    'snapshot merged + pending writes rebased',
    'upload acknowledged + retired',
    'write applied + queued for upload',
  ]);
});

test('a crash at any durable boundary loses and doubles no write', async () => {
  const boundaries = await recordDurableBoundaries(SEED);
  const failures: string[] = [];
  const perStep = new Map<string, { points: number; failed: number }>();
  for (const boundary of boundaries) {
    for (const when of CRASH_MOMENTS) {
      const result = await runCrashPoint(SEED, boundary.index, when);
      const key = `${durableStep(boundary)} | ${when}`;
      const row = perStep.get(key) ?? { points: 0, failed: 0 };
      row.points += 1;
      if (result.violations.length > 0) row.failed += 1;
      perStep.set(key, row);
      if (result.verdict?.crash?.boundary.index !== boundary.index) {
        failures.push(`${String(boundary.index)} ${when}: did not crash there`);
      }
      for (const violation of result.violations) {
        failures.push(`${String(boundary.index)} ${when}: ${violation}`);
      }
    }
  }
  for (const [key, row] of perStep) {
    process.stdout.write(
      `crash-points | ${key} | ${String(row.points)} | ${String(row.failed)}\n`
    );
  }
  expect(failures).toEqual([]);
}, 240_000);
