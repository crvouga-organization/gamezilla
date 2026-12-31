import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Scheduler } from './scheduler';

type Handle = {
  readonly id: number;
  readonly ms: number;
  readonly armedAt: number;
  cancelled: boolean;
};

export type TimerWatcher = {
  readonly set: (ms: number) => void;
  readonly calledOff: (ms: number, passedMs: number) => void;
};

const watchers = new Set<TimerWatcher>();

export function watchTimers(watcher: TimerWatcher): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

function isHandle(value: unknown): value is Handle {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'number'
  );
}

function cancelHandle(
  live: Map<number, Handle>,
  handle: unknown,
  now: number
): void {
  if (!isHandle(handle)) return;
  handle.cancelled = true;
  if (!live.delete(handle.id)) return;
  for (const watcher of watchers)
    watcher.calledOff(handle.ms, now - handle.armedAt);
}

const intervalSteps = {
  arm(scheduler: Scheduler, handle: Handle, fn: () => void, ms: number): void {
    scheduler.scheduleAfter(
      ms,
      () => {
        intervalSteps.fire(scheduler, handle, fn, ms);
      },
      'task',
      () => handle.cancelled
    );
  },
  fire(scheduler: Scheduler, handle: Handle, fn: () => void, ms: number): void {
    if (handle.cancelled) return;
    fn();
    if (handle.cancelled) return;
    intervalSteps.arm(scheduler, handle, fn, ms);
  },
};

export function createTimers(scheduler: Scheduler): Timers {
  let nextId = 1;
  const live = new Map<number, Handle>();
  const arm = (ms: number): Handle => {
    const handle: Handle = {
      id: nextId++,
      ms,
      armedAt: scheduler.clock.now(),
      cancelled: false,
    };
    live.set(handle.id, handle);
    for (const watcher of watchers) watcher.set(ms);
    return handle;
  };

  return {
    setTimeout: (fn: () => void, ms: number): unknown => {
      const handle = arm(ms);
      scheduler.scheduleAfter(
        ms,
        () => {
          if (handle.cancelled) return;
          live.delete(handle.id);
          fn();
        },
        'task',
        () => handle.cancelled
      );
      return handle;
    },
    clearTimeout: (handle: unknown): void => {
      cancelHandle(live, handle, scheduler.clock.now());
    },
    setInterval: (fn: () => void, ms: number): unknown => {
      const handle = arm(ms);
      intervalSteps.arm(scheduler, handle, fn, ms);
      return handle;
    },
    clearInterval: (handle: unknown): void => {
      cancelHandle(live, handle, scheduler.clock.now());
    },
  };
}

export type StallLimit = {
  readonly timers: Timers;
  readonly stallMs: number;
};

export class Stalled extends Error {
  constructor(what: string, stallMs: number) {
    assert.positive(stallMs, 'a stall limit is a positive duration');
    super(`${what} did not finish within ${String(stallMs)} ms of wall time`);
    this.name = 'Stalled';
  }
}

export function withinLimits<T>(
  limits: StallLimit | null,
  what: string,
  body: () => Promise<T>
): Promise<T> {
  if (limits === null) return body();
  const { timers, stallMs } = limits;
  return new Promise<T>((resolve, reject) => {
    const alarm = timers.setTimeout(
      () => reject(new Stalled(what, stallMs)),
      stallMs
    );
    body()
      .then(resolve, reject)
      .finally(() => timers.clearTimeout(alarm));
  });
}
