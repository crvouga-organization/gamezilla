import type { Timers } from '@platform/clock-shared/types';

type FrameView = {
  readonly requestAnimationFrame?: (
    callback: (timestampMs: number) => void
  ) => number;
  readonly cancelAnimationFrame?: (handle: number) => void;
};

const FRAME_FALLBACK_MS = 16;

export function createBrowserFramePort(args: {
  readonly view: FrameView;
  readonly timers: Timers;
  readonly now: () => number;
  readonly monotonicNow: () => number;
}) {
  const { view, timers } = args;
  const beforePostPaintListeners = new Set<() => void>();
  const fallbackTimers = new Map<number, unknown>();
  let nextFallback = 1;
  const requestByTimer = (callback: (timestampMs: number) => void): number => {
    const handle = nextFallback;
    nextFallback += 1;
    fallbackTimers.set(
      handle,
      timers.setTimeout(() => {
        fallbackTimers.delete(handle);
        callback(args.now());
      }, FRAME_FALLBACK_MS)
    );
    return handle;
  };
  return {
    monotonicNow: args.monotonicNow,
    synchronizedWithPaint: view.requestAnimationFrame !== undefined,
    request: (callback: (timestampMs: number) => void): number =>
      view.requestAnimationFrame?.(callback) ?? requestByTimer(callback),
    cancel: (handle: number): void => {
      if (view.requestAnimationFrame !== undefined) {
        view.cancelAnimationFrame?.(handle);
        return;
      }
      timers.clearTimeout(fallbackTimers.get(handle));
      fallbackTimers.delete(handle);
    },
    beforePostPaint: (): void => {
      for (const run of beforePostPaintListeners) run();
    },
    onBeforePostPaint: (run: () => void): (() => void) => {
      beforePostPaintListeners.add(run);
      return () => {
        beforePostPaintListeners.delete(run);
      };
    },
  };
}
