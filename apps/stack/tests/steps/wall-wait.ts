// @io-wall-ok clock timers
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';

export const wallWait = {
  now: () => wallClock.now(),
  sleep: (ms: number) =>
    new Promise<void>((resolve) => {
      wallTimers.setTimeout(() => resolve(), ms);
    }),
} as const;
