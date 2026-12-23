import { expect, test } from 'bun:test';
import { shutdownSyntheticPopulationWorker } from '@apps/synthetic-population-worker-ts/shutdown';

test.each([
  { drainFails: false, flushFails: false, code: 0 },
  { drainFails: true, flushFails: false, code: 1 },
  { drainFails: false, flushFails: true, code: 1 },
  { drainFails: true, flushFails: true, code: 1 },
])(
  'shutdown completes when drain=$drainFails and flush=$flushFails fail',
  async (input) => {
    const calls: string[] = [];
    await shutdownSyntheticPopulationWorker(
      () => {
        calls.push('drain');
        return input.drainFails
          ? Promise.reject(new Error('database unavailable'))
          : Promise.resolve();
      },
      () => {
        calls.push('flush');
        return input.flushFails
          ? Promise.reject(new Error('collector unavailable'))
          : Promise.resolve();
      },
      (code) => calls.push(`exit:${code}`)
    );
    expect(calls).toEqual(['drain', 'flush', `exit:${input.code}`]);
  }
);
