// @io-wall-ok clock
import type { Clock } from './types';

export const wallClock: Clock = {
  now: () => Date.now(),
};

export const monotonicClock: Clock = {
  now: () => performance.now(),
};
