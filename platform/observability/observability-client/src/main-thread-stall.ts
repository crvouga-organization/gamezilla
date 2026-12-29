import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import { ATTR } from '@platform/observability-shared/attributes';
import { startSpan } from '@platform/observability-shared/span';

export const STALL_PROBE_MS = 100;
export const STALL_THRESHOLD_MS = 100;

type StallTimers = {
  readonly setInterval: (fn: () => void, ms: number) => unknown;
  readonly clearInterval: (handle: unknown) => void;
};

type LongTaskWatch = (
  seen: (startMs: number, endMs: number) => void
) => () => void;

export function webLongTasks(
  timeOriginMs: number,
  Observer = globalThis.PerformanceObserver
): LongTaskWatch | undefined {
  if (!Number.isFinite(timeOriginMs)) return undefined;
  if (Observer?.supportedEntryTypes?.includes('longtask') !== true)
    return undefined;
  return (seen) => {
    const observer = new Observer((list) => {
      for (const { startTime, duration } of list.getEntries()) {
        const startMs = timeOriginMs + startTime;
        seen(startMs, startMs + duration);
      }
    });
    observer.observe({ type: 'longtask' });
    return () => observer.disconnect();
  };
}

export function installMainThreadStallWatch(args: {
  readonly now: () => number;
  readonly timers: StallTimers;
  readonly page: Pick<PageLifecycle, 'isHidden' | 'onVisibility'>;
  readonly longTasks?: LongTaskWatch | undefined;
}): () => void {
  const watch = args.longTasks ?? probeForStalls(args);
  let stopWatching: (() => void) | null = null;
  const stop = (): void => {
    stopWatching?.();
    stopWatching = null;
  };
  const follow = (): void => {
    if (args.page.isHidden()) stop();
    else stopWatching ??= watch(recordIfStalled);
  };
  const stopListening = args.page.onVisibility(follow);
  follow();
  return () => {
    stopListening();
    stop();
  };
}

function probeForStalls(args: {
  readonly now: () => number;
  readonly timers: StallTimers;
}): LongTaskWatch {
  return (seen) => {
    let expectedAt = args.now() + STALL_PROBE_MS;
    const handle = args.timers.setInterval(() => {
      const at = args.now();
      seen(expectedAt, at);
      expectedAt = at + STALL_PROBE_MS;
    }, STALL_PROBE_MS);
    return () => args.timers.clearInterval(handle);
  };
}

function recordIfStalled(startMs: number, endMs: number): void {
  if (endMs - startMs >= STALL_THRESHOLD_MS) recordStall(startMs, endMs);
}

function recordStall(startMs: number, endMs: number): void {
  const span = startSpan(
    'main_thread.stall',
    { [ATTR.APP_MAIN_THREAD_STALL_MS]: Math.round(endMs - startMs) },
    { startTime: startMs }
  );
  span.end(endMs);
}
