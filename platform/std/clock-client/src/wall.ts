// @io-wall-ok dynamic
import {
  bindFrameScheduler,
  createBrowserFramePort,
} from '@platform/clock-shared/frame-scheduler';
import type { Clock, Timers } from '@platform/clock-shared/types';

export function readFrameScheduler() {
  return bindFrameScheduler(globalThis);
}

export function createWallFramePort(timers: Timers, monotonic: Clock) {
  return createBrowserFramePort({
    view: globalThis,
    timers,
    monotonicNow: monotonic.now,
  });
}
