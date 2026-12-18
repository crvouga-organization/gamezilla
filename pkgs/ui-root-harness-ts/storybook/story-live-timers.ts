// @io-wall-ok timers
import type { Timers } from '@pkgs/clock-shared-ts/types';

export function createStoryLiveTimers(): Timers {
  const timeouts = new Map<unknown, ReturnType<typeof setTimeout>>();
  const intervals = new Map<unknown, ReturnType<typeof setInterval>>();
  return {
    setTimeout: (fn, ms) => {
      const token = Symbol('timeout');
      const handle = globalThis.setTimeout(() => {
        timeouts.delete(token);
        fn();
      }, ms);
      timeouts.set(token, handle);
      return token;
    },
    clearTimeout: (token) => {
      const handle = timeouts.get(token);
      if (handle === undefined) return;
      timeouts.delete(token);
      globalThis.clearTimeout(handle);
    },
    setInterval: (fn, ms) => {
      const token = Symbol('interval');
      intervals.set(token, globalThis.setInterval(fn, ms));
      return token;
    },
    clearInterval: (token) => {
      const handle = intervals.get(token);
      if (handle === undefined) return;
      intervals.delete(token);
      globalThis.clearInterval(handle);
    },
  };
}
