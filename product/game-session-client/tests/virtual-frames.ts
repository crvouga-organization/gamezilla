import type { Clock, Timers } from '@platform/clock-shared/types';
import type { FrameScheduler } from '@platform/game-sensory-client/live-position';

export function virtualFrames(time: {
  readonly clock: Clock;
  readonly timers: Timers;
}): FrameScheduler {
  const interval = 1000 / 60;
  const callbacks = new Map<number, (at: number) => void>();
  let next = 0;
  let timer: unknown = null;
  const refresh = () => {
    timer = null;
    const due = [...callbacks.values()];
    callbacks.clear();
    const at = time.clock.now();
    for (const callback of due) callback(at);
  };
  return {
    request: (callback) => {
      callbacks.set(++next, callback);
      if (timer === null) {
        const now = time.clock.now();
        const at = (Math.floor(now / interval) + 1) * interval;
        timer = time.timers.setTimeout(refresh, at - now);
      }
      return next;
    },
    cancel: (handle) => {
      callbacks.delete(handle);
      if (callbacks.size === 0 && timer !== null) {
        time.timers.clearTimeout(timer);
        timer = null;
      }
    },
  };
}
