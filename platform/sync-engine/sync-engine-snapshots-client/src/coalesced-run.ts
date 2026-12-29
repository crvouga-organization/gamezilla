import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';

export type CoalescedRun = {
  readonly schedule: () => void;
  readonly clear: () => void;
};

export function createCoalescedRun(
  timers: Timers,
  waitMs: number,
  run: () => void
): CoalescedRun {
  assert.nonNegative(waitMs, 'a coalesced run waits zero or more');
  let timer: unknown = null;
  const start = (): void => {
    timer = null;
    run();
  };
  return {
    schedule() {
      if (timer !== null) return;
      if (waitMs > 0) {
        timer = timers.setTimeout(start, waitMs);
        return;
      }
      timer = 'microtask';
      void Promise.resolve().then(() => {
        if (timer === 'microtask') start();
      });
    },
    clear() {
      if (timer !== null && timer !== 'microtask') timers.clearTimeout(timer);
      timer = null;
    },
  };
}
