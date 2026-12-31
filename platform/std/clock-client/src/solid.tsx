import type { Clock, Timers } from '@platform/clock-shared/types';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  onCleanup,
  type ParentProps,
} from 'solid-js';
import { beginPostPaintFrame, tryClaimPostPaintTurn } from './post-paint-turn';
import { createSteadyEffect } from './steady';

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

const POST_PAINT_BUDGET_MS = 8;

type PostPaintEntry = {
  readonly run: () => void;
  cancelled: boolean;
};

type PostPaintQueue = {
  readonly waiting: PostPaintEntry[];
  readonly due: PostPaintEntry[];
  frameHandle: number | null;
  timerHandle: unknown;
  timerPending: boolean;
  readonly scheduleFrame: () => void;
  readonly cancelIdleFrame: () => void;
  readonly cancelIdleTimer: () => void;
};

const postPaintQueues = new WeakMap<
  FramePort,
  WeakMap<Timers, PostPaintQueue>
>();

function dropCancelled(list: PostPaintEntry[]): void {
  for (let limit = list.length; limit > 0; limit--) {
    if (list[0]?.cancelled !== true) return;
    list.shift();
  }
}

function removeEntry(list: PostPaintEntry[], target: PostPaintEntry): void {
  const index = list.indexOf(target);
  if (index !== -1) list.splice(index, 1);
}

function postPaintBudgetSpent(
  frame: FramePort,
  startedAt: number | undefined
): boolean {
  const now = frame.monotonicNow;
  if (startedAt === undefined || now === undefined) return false;
  return now() - startedAt >= POST_PAINT_BUDGET_MS;
}

function runDuePostPaint(frame: FramePort, queue: PostPaintQueue): void {
  const startedAt = frame.monotonicNow?.();
  try {
    for (let limit = queue.due.length; limit > 0; limit--) {
      const entry = queue.due.shift();
      if (entry === undefined || entry.cancelled) continue;
      entry.run();
      dropCancelled(queue.due);
      if (queue.due.length > 0 && postPaintBudgetSpent(frame, startedAt)) break;
    }
  } finally {
    dropCancelled(queue.due);
    if (queue.due.length > 0) queue.scheduleFrame();
  }
}

function drainPostPaint(
  frame: FramePort,
  timers: Timers,
  queue: PostPaintQueue
): void {
  queue.timerPending = false;
  queue.timerHandle = undefined;
  dropCancelled(queue.due);
  if (queue.due.length === 0) return;
  if (!tryClaimPostPaintTurn(frame, timers)) {
    queue.scheduleFrame();
    return;
  }
  frame.beforePostPaint?.();
  runDuePostPaint(frame, queue);
}

function createPostPaintQueue(
  frame: FramePort,
  timers: Timers
): PostPaintQueue {
  const queue: PostPaintQueue = {
    waiting: [],
    due: [],
    frameHandle: null,
    timerHandle: undefined,
    timerPending: false,
    scheduleFrame: () => {
      if (queue.frameHandle !== null) return;
      if (queue.waiting.length === 0 && queue.due.length === 0) return;
      queue.frameHandle = frame.request(onPaint);
    },
    cancelIdleFrame: () => {
      if (queue.frameHandle === null) return;
      if (queue.waiting.length > 0 || queue.due.length > 0) return;
      frame.cancel(queue.frameHandle);
      queue.frameHandle = null;
    },
    cancelIdleTimer: () => {
      if (!queue.timerPending || queue.due.length > 0) return;
      timers.clearTimeout(queue.timerHandle);
      queue.timerHandle = undefined;
      queue.timerPending = false;
    },
  };
  const onPaint = (): void => {
    queue.frameHandle = null;
    beginPostPaintFrame(frame, timers);
    for (const entry of queue.waiting.splice(0, queue.waiting.length)) {
      if (!entry.cancelled) queue.due.push(entry);
    }
    dropCancelled(queue.due);
    if (queue.due.length === 0 || queue.timerPending) return;
    queue.timerPending = true;
    queue.timerHandle = timers.setTimeout(
      () => drainPostPaint(frame, timers, queue),
      0
    );
  };
  return queue;
}

function postPaintQueueFor(frame: FramePort, timers: Timers): PostPaintQueue {
  let byTimers = postPaintQueues.get(frame);
  if (byTimers === undefined) {
    byTimers = new WeakMap();
    postPaintQueues.set(frame, byTimers);
  }
  const existing = byTimers.get(timers);
  if (existing !== undefined) return existing;
  const created = createPostPaintQueue(frame, timers);
  byTimers.set(timers, created);
  return created;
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
  const queue = postPaintQueueFor(frame, timers);
  const entry: PostPaintEntry = { run, cancelled: false };
  queue.waiting.push(entry);
  queue.scheduleFrame();
  return () => {
    if (entry.cancelled) return;
    entry.cancelled = true;
    removeEntry(queue.waiting, entry);
    removeEntry(queue.due, entry);
    queue.cancelIdleTimer();
    queue.cancelIdleFrame();
  };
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
  const ctx = useClockContext();
  const [tick, setTick] = createSignal(0);
  const reading = createMemo(() => {
    const turn = tick();
    const { clock, timers, visibility } = ctx;
    const nowMs = clock.now();
    const value = compute(nowMs);
    return {
      turn,
      value,
      at: changesAt(value, nowMs),
      clock,
      timers,
      visibility,
    };
  });
  createSteadyEffect(reading, ({ at, clock, timers, visibility }) => {
    if (at === null) return;
    const waitForChange = () =>
      timers.setTimeout(
        () => setTick((n) => n + 1),
        Math.max(0, at - clock.now())
      );
    let handle = waitForChange();
    const stopWatching = visibility?.subscribe(() => {
      timers.clearTimeout(handle);
      handle = waitForChange();
    });
    return () => {
      stopWatching?.();
      timers.clearTimeout(handle);
    };
  });
  return () => reading().value;
}
