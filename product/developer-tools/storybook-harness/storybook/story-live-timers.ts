// @io-wall-ok timers

import type { Timers } from '@platform/clock-shared/types';

export type StoryLiveTimers = Timers & {
  readonly dispose: () => void;
};

export function createStoryLiveTimers(): StoryLiveTimers {
  const activeTimeouts = new Map<unknown, ReturnType<typeof setTimeout>>();
  const activeIntervals = new Map<unknown, ReturnType<typeof setInterval>>();

  return {
    setTimeout(callback: () => void, ms: number): unknown {
      const token = Symbol('story-timeout');
      const handle = setTimeout(() => {
        activeTimeouts.delete(token);
        callback();
      }, ms);
      activeTimeouts.set(token, handle);
      return token;
    },
    clearTimeout(handle: unknown): void {
      const native = activeTimeouts.get(handle);
      if (native === undefined) return;
      activeTimeouts.delete(handle);
      clearTimeout(native);
    },
    setInterval(callback: () => void, ms: number): unknown {
      const token = Symbol('story-interval');
      const handle = setInterval(callback, ms);
      activeIntervals.set(token, handle);
      return token;
    },
    clearInterval(handle: unknown): void {
      const native = activeIntervals.get(handle);
      if (native === undefined) return;
      activeIntervals.delete(handle);
      clearInterval(native);
    },
    dispose(): void {
      for (const handle of activeTimeouts.values()) clearTimeout(handle);
      activeTimeouts.clear();
      for (const handle of activeIntervals.values()) clearInterval(handle);
      activeIntervals.clear();
    },
  };
}
