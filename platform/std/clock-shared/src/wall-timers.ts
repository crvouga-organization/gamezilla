// @io-wall-ok timers
import { sleep } from './sleep.ts';
import type { Timers } from './types';

type WallTimerHandle = ReturnType<typeof globalThis.setTimeout>;

function isWallTimerHandle(handle: unknown): handle is WallTimerHandle {
  return (
    typeof handle === 'number' ||
    (typeof handle === 'object' && handle !== null)
  );
}

export const wallTimers: Timers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => {
    if (isWallTimerHandle(handle)) globalThis.clearTimeout(handle);
  },
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (handle) => {
    if (isWallTimerHandle(handle)) globalThis.clearInterval(handle);
  },
};

export function wallSleep(ms: number): Promise<void> {
  return sleep(ms, wallTimers);
}

export function wallTimeoutSignal(ms: number): AbortSignal {
  return AbortSignal.timeout(ms);
}
