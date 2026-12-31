// @io-wall-ok clock timers
import type {
  Clock,
  Timers,
} from '@platform/factory-console-shared/console-ports';

export const browserClock: Clock = { now: () => Date.now() };

export const browserTimers: Timers = {
  every: (ms, run) => {
    const id = setInterval(run, ms);
    return () => clearInterval(id);
  },
};
