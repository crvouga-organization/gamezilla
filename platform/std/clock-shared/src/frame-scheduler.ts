import type { Clock, Paint, Timers } from './types';

const DEFAULT_FRAME_MS = 16;

export type FrameScheduler = {
  readonly requestAnimationFrame: (cb: (ts: number) => void) => number;
  readonly cancelAnimationFrame: (id: number) => void;
};

export function bindFrameScheduler(
  host: Partial<FrameScheduler>
): FrameScheduler | null {
  const request = host.requestAnimationFrame;
  const cancel = host.cancelAnimationFrame;
  if (typeof request !== 'function' || typeof cancel !== 'function')
    return null;
  return {
    requestAnimationFrame: request.bind(host),
    cancelAnimationFrame: cancel.bind(host),
  };
}

export function createTimerAnimationFramePort(
  clock: Pick<Clock, 'now'>,
  timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>
): Paint {
  let nextHandle = 1;
  const cancels = new Map<number, () => void>();
  return {
    request(callback) {
      const id = nextHandle++;
      const timer = timers.setTimeout(() => {
        cancels.delete(id);
        callback(clock.now());
      }, DEFAULT_FRAME_MS);
      cancels.set(id, () => timers.clearTimeout(timer));
      return id;
    },
    cancel(handle) {
      const stop = cancels.get(handle);
      if (stop === undefined) return;
      cancels.delete(handle);
      stop();
    },
  };
}

export function createBrowserFramePort({
  view,
  timers,
  monotonicNow,
}: {
  readonly view: Partial<FrameScheduler>;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly monotonicNow: () => number;
}) {
  const scheduler = bindFrameScheduler(view);
  const frames =
    scheduler === null
      ? createTimerAnimationFramePort({ now: monotonicNow }, timers)
      : {
          request: scheduler.requestAnimationFrame,
          cancel: scheduler.cancelAnimationFrame,
        };
  const beforePostPaintListeners = new Set<() => void>();
  return {
    ...frames,
    monotonicNow,
    synchronizedWithPaint: scheduler !== null,
    beforePostPaint: () => {
      for (const run of beforePostPaintListeners) run();
    },
    onBeforePostPaint: (run: () => void) => {
      beforePostPaintListeners.add(run);
      return () => {
        beforePostPaintListeners.delete(run);
      };
    },
  };
}
