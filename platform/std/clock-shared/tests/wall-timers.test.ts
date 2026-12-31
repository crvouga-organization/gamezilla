// @io-wall-ok timers
import { expect, test } from 'bun:test';
import { wallSleep, wallTimeoutSignal, wallTimers } from '../src/wall-timers';

test('cleared wall timers stay cancelled across a sleep', async () => {
  const calls: string[] = [];
  const timeout = wallTimers.setTimeout(() => calls.push('timeout'), 0);
  const interval = wallTimers.setInterval(() => calls.push('interval'), 1);
  wallTimers.clearTimeout(timeout);
  wallTimers.clearInterval(interval);
  await wallSleep(5);
  expect(calls).toEqual([]);
});

test('a timeout signal aborts an outstanding operation with a timeout reason', async () => {
  const signal = wallTimeoutSignal(1);
  expect(signal.aborted).toBe(false);
  await new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
  expect(signal.aborted).toBe(true);
  expect(signal.reason).toMatchObject({ name: 'TimeoutError' });
});

test('wall timers fire timeouts and intervals and honour cancellation', async () => {
  let fired = 0;
  const handle = wallTimers.setTimeout(() => {
    fired += 1;
  }, 1);
  wallTimers.clearTimeout(handle);
  await wallSleep(10);
  expect(fired).toBe(0);

  await new Promise<void>((resolve) => {
    wallTimers.setTimeout(() => resolve(), 1);
  });

  let ticks = 0;
  const interval = wallTimers.setInterval(() => {
    ticks += 1;
  }, 1);
  await wallSleep(10);
  wallTimers.clearInterval(interval);
  const settled = ticks;
  await wallSleep(10);
  expect(settled).toBeGreaterThan(0);
  expect(ticks).toBe(settled);
});

test('wallTimeoutSignal aborts after the requested delay', async () => {
  const signal = wallTimeoutSignal(5);
  expect(signal.aborted).toBe(false);
  await wallSleep(15);
  expect(signal.aborted).toBe(true);
});
