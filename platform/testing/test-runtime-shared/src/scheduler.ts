import { present } from '@platform/assert-shared/present';
import type { SeededRng } from '@platform/uuid-shared/seeded-rng';
import type { VirtualClock } from './clock';
import type { Decisions } from './decisions';
import type { DrainContext } from './scheduler-core';
import {
  pushTask,
  runForDuration,
  runUntilPred,
  runUntilQuiescentHeap,
  sleepForDuration,
} from './scheduler-core';
import type { Task, TaskBody } from './scheduler-types';
import type { TraceRecorder } from './trace';

type TaskOptions =
  | string
  | { readonly scope?: string; readonly cancelled?: () => boolean };

export type Scheduler = {
  readonly clock: VirtualClock;
  readonly scheduleAt: (
    at: number,
    run: TaskBody,
    label?: string,
    options?: TaskOptions
  ) => void;
  readonly scheduleAfter: (
    ms: number,
    run: TaskBody,
    label?: string,
    cancelled?: () => boolean
  ) => void;
  readonly pendingTaskCount: () => number;
  readonly futureDelays: (maxMs: number) => readonly number[];
  readonly nextDueAt: () => number | null;
  readonly reset: (atMs: number) => void;
  readonly runFor: (durationMs: number) => Promise<void>;
  readonly sleep: (durationMs: number) => Promise<void>;
  readonly starvedAdvances: () => number;
  readonly runUntilQuiescent: (opts?: {
    readonly maxSteps?: number;
    readonly maxVirtualMs?: number;
  }) => Promise<void>;
  readonly runUntil: (
    pred: () => boolean | Promise<boolean>,
    opts?: { readonly maxVirtualMs?: number; readonly maxSteps?: number }
  ) => Promise<boolean>;
};

export type SchedulerOptions = {
  readonly trace?: TraceRecorder;
  readonly choiceRng?: SeededRng;
  readonly decisions?: Decisions;
};

function createDrainGate(): <T>(fn: () => Promise<T>) => Promise<T> {
  let draining = false;
  return async (fn) => {
    if (draining) throw new Error('Scheduler: nested drain');
    draining = true;
    try {
      return await fn();
    } finally {
      draining = false;
    }
  };
}

function drainContexts(
  clock: VirtualClock,
  heap: Task[],
  opts: SchedulerOptions
): {
  readonly open: () => DrainContext;
  readonly stats: DrainContext['stats'];
} {
  const inFlight: DrainContext['inFlight'] = [];
  const stats: DrainContext['stats'] = { starvedAdvances: 0 };
  const { choiceRng, decisions, trace } = opts;
  return {
    stats,
    open: () => ({
      heap,
      clock,
      inFlight,
      budget: { steps: 0 },
      stats,
      ...(choiceRng !== undefined ? { choiceRng } : {}),
      ...(decisions !== undefined ? { decisions } : {}),
      ...(trace !== undefined ? { trace } : {}),
    }),
  };
}

function enqueueTask(
  heap: Task[],
  trace: TraceRecorder | undefined
): Scheduler['scheduleAt'] {
  let seq = 0;
  return (
    at: number,
    run: TaskBody,
    label = 'task',
    options: TaskOptions = ''
  ): void => {
    if (!(at >= 0) || !Number.isFinite(at)) {
      throw new Error(`Scheduler.scheduleAt: bad at ${at}`);
    }
    const { scope = '', cancelled } =
      typeof options === 'string' ? { scope: options } : options;
    const taskId = seq++;
    pushTask(heap, {
      at,
      id: taskId,
      run,
      label,
      scope,
      ...(cancelled && { cancelled }),
    });
    trace?.record({ type: 'task_create', taskId, at, label });
  };
}

function futureDelays(heap: readonly Task[], now: number, maxMs: number) {
  const delays: number[] = [];
  for (const { at, cancelled } of heap) {
    const delay = at - now;
    if (delay > maxMs) break;
    if (delay <= 0 || delay === delays.at(-1) || cancelled?.()) continue;
    delays.push(delay);
  }
  return delays;
}

export function createScheduler(
  clock: VirtualClock,
  opts: SchedulerOptions = {}
): Scheduler {
  const heap: Task[] = [];
  const gate = createDrainGate();
  const contexts = drainContexts(clock, heap, opts);

  const scheduleAt = enqueueTask(heap, opts.trace);

  return {
    clock,
    scheduleAt,
    scheduleAfter: (ms, run, label, cancelled) =>
      scheduleAt(
        clock.now() + Math.max(0, ms),
        run,
        label,
        cancelled && { cancelled }
      ),
    futureDelays: (maxMs) => futureDelays(heap, clock.now(), maxMs),
    pendingTaskCount: () => heap.length,
    nextDueAt: () =>
      heap.length === 0 ? null : present(heap[0], 'heap[0]').at,
    reset(atMs) {
      heap.length = 0;
      clock.reset(atMs);
    },
    starvedAdvances: () => contexts.stats.starvedAdvances,
    runFor: (durationMs) =>
      gate(() => runForDuration(contexts.open(), durationMs)),
    sleep: (durationMs) =>
      gate(() => sleepForDuration(contexts.open(), durationMs)),
    runUntilQuiescent: (limits) =>
      gate(() => runUntilQuiescentHeap(contexts.open(), limits)),
    runUntil: (pred, limits) =>
      gate(() =>
        runUntilPred({
          ctx: contexts.open(),
          pred,
          ...(limits !== undefined ? { opts: limits } : {}),
        })
      ),
  };
}
