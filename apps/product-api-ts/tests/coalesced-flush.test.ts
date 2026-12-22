import { expect, test } from 'bun:test';
import {
  createCoalescedFlush,
  TELEMETRY_FLUSH_WINDOW_MS,
} from '@apps/product-api-ts/coalesced-flush';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';

function flushes() {
  const { clock, timers } = createHarnessClock();
  let count = 0;
  const background: Promise<unknown>[] = [];
  const flushWith = createCoalescedFlush({
    forceFlush: async () => {
      count += 1;
    },
    now: clock.now,
    timers,
  });
  return {
    clock,
    background,
    count: () => count,
    request: () => flushWith((work) => background.push(work)),
  };
}

test('a hundred requests inside one window send telemetry once', async () => {
  const run = flushes();
  for (let i = 0; i < 100; i++) run.request();
  expect(run.background).toHaveLength(1);
  expect(run.count()).toBe(0);
  run.clock.advance(TELEMETRY_FLUSH_WINDOW_MS);
  await Promise.all(run.background);
  expect(run.count()).toBe(1);
});

test('a request after the window sends its own telemetry', async () => {
  const run = flushes();
  for (let i = 0; i < 2; i++) {
    run.request();
    run.clock.advance(TELEMETRY_FLUSH_WINDOW_MS);
    await Promise.all(run.background);
  }
  expect(run.count()).toBe(2);
});

test('an invocation that dies before its flush does not silence the isolate', () => {
  const run = flushes();
  run.request();
  run.clock.set(run.clock.now() + 2 * TELEMETRY_FLUSH_WINDOW_MS + 1);
  run.request();
  expect(run.background).toHaveLength(2);
});
