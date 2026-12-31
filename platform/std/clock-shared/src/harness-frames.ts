import type { Clock, Timers } from './types';

type FrameCallback = (at: number) => void;

export type HarnessFrames = {
  readonly request: (callback: FrameCallback) => number;
  readonly cancel: (handle: number) => void;
};

export type CreateHarnessFramesArgs = {
  readonly clock: Clock;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly refreshHz?: number;
};

const REFRESH_HZ = 60;

export function createHarnessFrames({
  clock,
  timers,
  refreshHz = REFRESH_HZ,
}: CreateHarnessFramesArgs): HarnessFrames {
  if (!(refreshHz > 0) || !Number.isFinite(refreshHz))
    throw new Error(`HarnessFrames: bad refresh rate ${refreshHz}`);
  const interval = 1000 / refreshHz;
  const waiting = new Map<number, FrameCallback>();
  let lastHandle = 0;
  let timer: unknown = null;
  let shownAt = Number.NEGATIVE_INFINITY;
  const nextRefresh = (now: number): number => {
    const shownSoFar = Math.floor((now * refreshHz) / 1000);
    const boundary = (shownSoFar + 1) * interval;
    const wasShown = Math.abs(boundary - shownAt) < interval / 2;
    return wasShown ? boundary + interval : boundary;
  };
  const refresh = (): void => {
    timer = null;
    const at = clock.now();
    for (const [handle, callback] of [...waiting])
      if (waiting.delete(handle)) callback(at);
  };
  return {
    request: (callback) => {
      lastHandle += 1;
      waiting.set(lastHandle, callback);
      if (timer === null) {
        const now = clock.now();
        const due = nextRefresh(now);
        timer = timers.setTimeout(() => {
          shownAt = due;
          refresh();
        }, due - now);
      }
      return lastHandle;
    },
    cancel: (handle) => {
      waiting.delete(handle);
      if (waiting.size > 0 || timer === null) return;
      timers.clearTimeout(timer);
      timer = null;
    },
  };
}
