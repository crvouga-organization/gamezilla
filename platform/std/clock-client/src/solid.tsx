import type { Clock, Timers } from '@platform/clock-shared/types';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  type ParentProps,
} from 'solid-js';

export type FramePort = {
  readonly monotonicNow?: () => number;
  readonly synchronizedWithPaint?: boolean;
  readonly request: (callback: (timestampMs: number) => void) => number;
  readonly cancel: (handle: number) => void;
  readonly beforePostPaint?: (() => void) | undefined;
  readonly onBeforePostPaint?: ((run: () => void) => () => void) | undefined;
};

export type VisibilityPort = {
  readonly isVisible: () => boolean;
  readonly subscribe: (onChange: () => void) => () => void;
};

export type ClockContextValue = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly frame?: FramePort | undefined;
  readonly visibility?: VisibilityPort | undefined;
};

const ClockContext = defineContext<ClockContextValue>('Clock');

export type ClockProviderProps = ParentProps<ClockContextValue>;

/**
 * Injects {@link Clock} + {@link Timers} for the Solid tree.
 * Both are required — construct wall/harness clocks at a composition root.
 */
export function ClockProvider(props: ClockProviderProps): JSX.Element {
  return (
    <ClockContext.Provider value={props}>
      {props.children}
    </ClockContext.Provider>
  );
}

export function useClockContext(): ClockContextValue {
  return ClockContext.use();
}

export function useClock(): Clock {
  return ClockContext.use().clock;
}

export function useTimers(): Timers {
  return ClockContext.use().timers;
}

export function useOptionalTimers(): Timers | undefined {
  return ClockContext.useOptional()?.timers;
}

export function useOptionalFramePort(): FramePort | undefined {
  return ClockContext.useOptional()?.frame;
}

export function useOptionalVisibilityPort(): VisibilityPort | undefined {
  return ClockContext.useOptional()?.visibility;
}

export function afterPaint(
  frame: FramePort | undefined,
  timers: Timers,
  run: () => void
): () => void {
  if (!frame?.synchronizedWithPaint) {
    run();
    return () => undefined;
  }
  let stop = (): void => frame.cancel(request);
  const request = frame.request(() => {
    const handle = timers.setTimeout(() => {
      frame.beforePostPaint?.();
      run();
    }, 0);
    stop = () => timers.clearTimeout(handle);
  });
  return () => stop();
}

export function useShownChoice() {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const [opening, setOpening] = createSignal<string | undefined>(undefined);
  let pendingChoice: string | undefined;
  let stop = (): void => undefined;
  onCleanup(() => {
    pendingChoice = undefined;
    stop();
  });
  const openAfterShowing = (choice: string, open: () => void): void => {
    if (pendingChoice === choice) return;
    stop();
    if (timers === undefined) {
      pendingChoice = undefined;
      open();
      return;
    }
    pendingChoice = choice;
    setOpening(choice);
    stop = afterPaint(frame, timers, () => {
      pendingChoice = undefined;
      setOpening(undefined);
      open();
    });
  };
  return { opening, openAfterShowing };
}

export function createTimedValue<T>(
  compute: (nowMs: number) => T,
  changesAt: (value: T, nowMs: number) => number | null
): Accessor<T> {
  const clock = useClock();
  const timers = useTimers();
  const [tick, setTick] = createSignal(0);
  const reading = createMemo(() => {
    tick();
    const nowMs = clock.now();
    const value = compute(nowMs);
    return { value, nowMs, at: changesAt(value, nowMs) };
  });
  createEffect(reading, ({ at, nowMs }) => {
    if (at === null) return;
    const handle = timers.setTimeout(
      () => setTick((n) => n + 1),
      Math.max(0, at - nowMs)
    );
    return () => timers.clearTimeout(handle);
  });
  return () => reading().value;
}
