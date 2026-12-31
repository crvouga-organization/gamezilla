import { expect, test } from 'bun:test';
import { createHarnessClock } from '../src/harness-clock';
import { sleep } from '../src/sleep';

test('sleep completes only at the requested deadline and releases its timer', async () => {
  const { clock, timers } = createHarnessClock();
  let resumed = false;
  const pending = sleep(100, timers).then(() => {
    resumed = true;
  });
  clock.advance(99);
  await Promise.resolve();
  expect(resumed).toBe(false);
  expect(clock.pendingOneShotCount()).toBe(1);
  clock.advance(1);
  await pending;
  expect(resumed).toBe(true);
  expect(clock.pendingOneShotCount()).toBe(0);
});
