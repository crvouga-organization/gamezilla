// @io-wall-ok clock timers
import { wallClock, wallTimers } from '@platform/clock-shared/wall';

export const wallWait = {
  now: () => wallClock.now(),
  sleep: (ms: number) =>
    new Promise<void>((resolve) => {
      wallTimers.setTimeout(() => resolve(), ms);
    }),
} as const;
