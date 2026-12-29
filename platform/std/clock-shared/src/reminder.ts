import type { Timers } from './types';

export type Reminder = {
  readonly isSet: () => boolean;
  readonly setIn: (ms: number) => void;
  readonly clear: () => void;
};

export function createReminder(
  timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>,
  remind: () => void
): Reminder {
  let running: unknown = null;
  return {
    isSet: () => running !== null,
    setIn(ms) {
      if (running !== null) return;
      running = timers.setTimeout(() => {
        running = null;
        remind();
      }, ms);
    },
    clear() {
      if (running !== null) timers.clearTimeout(running);
      running = null;
    },
  };
}
