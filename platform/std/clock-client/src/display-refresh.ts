import type { Timers } from '@platform/clock-shared/types';
import {
  observeWhileActive,
  ScreenActivityContext,
} from '@platform/solid-context-client/screen-activity';
import { type Accessor, onCleanup, untrack, useContext } from 'solid-js';
import {
  createTimedValue,
  type FramePort,
  useClock,
  useOptionalFramePort,
  useOptionalTimers,
} from './solid';

const SLICE_MS = 1;
const GROUP_SIZE = 6;
const MAX_PER_PAINT = 24;

export function useDisplayRefresh() {
  const parent = useContext(ScreenActivityContext);
  if (parent?.refresh) return parent.refresh;
  const frame = untrack(useOptionalFramePort);
  const timers = untrack(useOptionalTimers);
  return frame?.synchronizedWithPaint && timers
    ? displayRefresh(frame, timers)
    : undefined;
}

function displayRefresh(frame: FramePort, timers: Timers) {
  const waiting = new Set<() => void>();
  let frameId: number | undefined;
  let fallback: unknown;
  let flushing = false;
  function cancel() {
    if (frameId === undefined) return;
    frame.cancel(frameId);
    frameId = undefined;
    timers.clearTimeout(fallback);
  }
  const tick = {
    start() {
      cancel();
      flushing = true;
      void drain().finally(() => {
        flushing = false;
        schedule();
      });
    },
  };
  function schedule() {
    if (flushing || frameId !== undefined || !waiting.size) return;
    frameId = frame.request(tick.start);
    fallback = timers.setTimeout(tick.start, 80);
  }
  async function drain() {
    const start = frame.monotonicNow?.() ?? 0;
    const limit = Math.min(waiting.size, MAX_PER_PAINT);
    let count = 0;
    for (const run of waiting) {
      waiting.delete(run);
      run();
      if (++count === limit) break;
      if (count % GROUP_SIZE !== 0) continue;
      await Promise.resolve();
      if ((frame.monotonicNow?.() ?? 0) - start >= SLICE_MS) break;
    }
  }
  onCleanup(() => {
    cancel();
    waiting.clear();
  });
  return (publish: () => void) => {
    waiting.add(publish);
    schedule();
    return () => {
      waiting.delete(publish);
      if (!waiting.size) cancel();
    };
  };
}

export {
  foregroundInput,
  whenForegroundIdle,
} from '@platform/clock-shared/foreground-work';
export { useScreenActive } from '@platform/solid-context-client/screen-activity';

export function createDisplayTimedValue<T>(
  compute: (nowMs: number) => T,
  changesAt: (value: T, nowMs: number) => number | null
): Accessor<T> {
  const clock = untrack(useClock);
  return observeWhileActive(
    () => createTimedValue(compute, changesAt),
    () => compute(clock.now())
  );
}
