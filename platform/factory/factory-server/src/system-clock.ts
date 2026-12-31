// @io-wall-ok clock timers
import type { Clock } from '@platform/factory-shared/host-ports';

export const systemClock: Clock = {
  now: Date.now,
  sleep: (ms) => Bun.sleep(ms),
};
