import { frameWork } from '@platform/clock-shared/frame-work';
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

export function useFrameWork() {
  const frame = untrack(useOptionalFramePort);
  const timers = untrack(useOptionalTimers);
  if (!frame?.synchronizedWithPaint || !timers) return;
  return frameWork(frame, timers, frame.monotonicNow ?? untrack(useClock).now);
}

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
  const work = frameWork(
    frame,
    timers,
    frame.monotonicNow ?? untrack(useClock).now
  );
  const waiting = new Map<() => void, { cancel: () => void }>();
  onCleanup(() => {
    for (const entry of waiting.values()) entry.cancel();
    waiting.clear();
  });
  function submit(publish: () => void, kind: 'initial' | 'refresh') {
    const pending = waiting.get(publish);
    if (pending) return pending.cancel;
    const stop = work.submit({
      kind,
      checkpoints: 1,
      run() {
        waiting.delete(publish);
        publish();
      },
    });
    if (!stop) return undefined;
    const entry = {
      cancel() {
        if (waiting.get(publish) !== entry) return;
        waiting.delete(publish);
        stop();
      },
    };
    waiting.set(publish, entry);
    return entry.cancel;
  }
  const refresh = (publish: () => void) =>
    submit(publish, 'refresh') ?? (() => undefined);
  refresh.initial = (publish: () => void) => submit(publish, 'initial');
  return refresh;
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
