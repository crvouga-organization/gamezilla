import { expect, test } from 'bun:test';
import { waitQuiescence } from '@pkgs/harness-root-shared-ts/idle';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import { inVirtualTime } from '../src/product-server';

const LONG_AGO_SET_MS = 25_000;
const BACKOFF_MS = 3;
const TURNS_OF_WORK = 6;

test('the clock never leaps over a cleared timer while the work is still going on', async () => {
  const session = await virtualTimeRuntime({ startTime: 0 }).open('leap');
  try {
    const { timers, clock } = session.ports;
    timers.clearTimeout(timers.setTimeout(() => undefined, LONG_AGO_SET_MS));
    const endedAt = await inVirtualTime(session, async () => {
      await new Promise<void>((resolve) => {
        timers.setTimeout(resolve, BACKOFF_MS);
      });
      for (let turn = 0; turn < TURNS_OF_WORK; turn += 1)
        await waitQuiescence();
      return clock.now();
    });
    expect(endedAt).toBe(BACKOFF_MS);
  } finally {
    await session.dispose();
  }
});
