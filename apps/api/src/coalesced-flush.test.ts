import { describe, expect, test } from 'bun:test';
import { createCoalescedFlush } from './coalesced-flush';

describe('createCoalescedFlush', () => {
  test('coalesces calls inside the flush window into one flush', async () => {
    let now = 0;
    let flushes = 0;
    let scheduled:
      | { readonly callback: () => void; readonly delay: number }
      | undefined;
    const waitUntilPromises: Promise<unknown>[] = [];
    const flushWith = createCoalescedFlush({
      forceFlush: async () => {
        flushes += 1;
      },
      now: () => now,
      timers: {
        setTimeout: (callback: () => void, delay: number) => {
          scheduled = { callback, delay };
          return 1;
        },
      },
    });
    flushWith((promise) => {
      waitUntilPromises.push(promise);
    });
    now = 1_000;
    flushWith((promise) => {
      waitUntilPromises.push(promise);
    });
    expect(waitUntilPromises).toHaveLength(1);
    expect(scheduled?.delay).toBe(10_000);
    expect(flushes).toBe(0);
    if (scheduled === undefined) throw new Error('expected a scheduled flush');
    scheduled.callback();
    await Promise.all(waitUntilPromises);
    expect(flushes).toBe(1);
  });
});
