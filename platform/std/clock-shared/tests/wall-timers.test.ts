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
