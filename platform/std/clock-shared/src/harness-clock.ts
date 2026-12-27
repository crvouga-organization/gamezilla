import type { Clock, Timers } from './types';

export type HarnessClock = Clock & {
  readonly advance: (ms: number) => void;
  readonly set: (ms: number) => void;
  readonly reset: (ms: number) => void;
  readonly nextDueAt: () => number | null;
  readonly pendingOneShotCount: () => number;
};

type TimerEntry = {
  readonly id: number;
  at: number;
  readonly fn: () => void;
  readonly intervalMs: number | null;
};

export type CreateHarnessClockArgs = {
  readonly startMs?: number;
};

export type HarnessClockBundle = {
  readonly clock: HarnessClock;
  readonly timers: Timers;
};

type HarnessClockState = {
  now: number;
  nextId: number;
  readonly entries: Map<number, TimerEntry>;
};

type TaskCheckpointSlot = {
  current: (() => void) | undefined;
};

const MAX_FLUSH_CALLBACKS = 1_000_000;

function createTaskCheckpointSlot(): TaskCheckpointSlot {
  return { current: undefined };
}

const taskCheckpointSlot = createTaskCheckpointSlot();

export function setHarnessTaskCheckpoint(
  checkpoint: (() => void) | undefined
): void {
  taskCheckpointSlot.current = checkpoint;
}

function soonestDueEntry(
  state: HarnessClockState,
  bound: number
): TimerEntry | null {
  let due: TimerEntry | null = null;
  for (const entry of state.entries.values()) {
    if (entry.at <= bound && (due === null || entry.at < due.at)) {
      due = entry;
    }
  }
  return due;
}

function fireEntry(state: HarnessClockState, due: TimerEntry): void {
  if (due.intervalMs === null) {
    state.entries.delete(due.id);
  } else {
    due.at = due.at + due.intervalMs;
  }
  due.fn();
  taskCheckpointSlot.current?.();
}

function flushDueUpTo(state: HarnessClockState, target: number): void {
  for (let fired = 0; fired < MAX_FLUSH_CALLBACKS; fired++) {
    const due = soonestDueEntry(state, target);
    if (due === null) return;
    // Step the clock to the timer's due time before firing it, so callbacks
    // observe their scheduled time and intervals reschedule from it.
    state.now = due.at;
    fireEntry(state, due);
  }
  const due = soonestDueEntry(state, target);
  if (due !== null && due.at <= target) {
    throw new Error(
      `HarnessClock: timers still due after ${MAX_FLUSH_CALLBACKS} callbacks in one advance`
    );
  }
}

function earliestPendingAt(state: HarnessClockState): number | null {
  let soonest: number | null = null;
  for (const entry of state.entries.values()) {
    if (soonest === null || entry.at < soonest) soonest = entry.at;
  }
  return soonest;
}

function countOneShots(state: HarnessClockState): number {
  let count = 0;
  for (const entry of state.entries.values()) {
    if (entry.intervalMs === null) count += 1;
  }
  return count;
}

function advanceBy(state: HarnessClockState, ms: number): void {
  if (!(ms >= 0) || !Number.isFinite(ms)) {
    throw new Error(`HarnessClock.advance: bad delta ${ms}`);
  }
  const target = state.now + ms;
  flushDueUpTo(state, target);
  state.now = target;
}

function setNow(state: HarnessClockState, ms: number): void {
  if (!(ms >= state.now) || !Number.isFinite(ms)) {
    throw new Error(
      `HarnessClock.set: cannot go backwards (${ms} < ${state.now})`
    );
  }
  flushDueUpTo(state, ms);
  state.now = ms;
}

function resetTo(state: HarnessClockState, ms: number): void {
  if (!Number.isFinite(ms)) {
    throw new Error(`HarnessClock.reset: bad time ${ms}`);
  }
  state.now = ms;
  state.entries.clear();
}

function createClock(state: HarnessClockState): HarnessClock {
  return {
    now: () => state.now,
    advance: (ms: number): void => advanceBy(state, ms),
    set: (ms: number): void => setNow(state, ms),
    reset: (ms: number): void => resetTo(state, ms),
    nextDueAt: (): number | null => earliestPendingAt(state),
    pendingOneShotCount: (): number => countOneShots(state),
  };
}

function scheduleEntry(
  state: HarnessClockState,
  fn: () => void,
  at: number,
  intervalMs: number | null
): number {
  const id = state.nextId++;
  state.entries.set(id, { id, at, fn, intervalMs });
  return id;
}

function removeEntry(state: HarnessClockState, handle: unknown): void {
  if (typeof handle === 'number') state.entries.delete(handle);
}

function createTimers(state: HarnessClockState): Timers {
  return {
    setTimeout: (fn, ms) => {
      if (!Number.isFinite(ms)) throw new Error(`HarnessClock.setTimeout: bad delay ${ms}`);
      return scheduleEntry(state, fn, state.now + Math.max(0, ms), null);
    },
    clearTimeout: (handle) => removeEntry(state, handle),
    setInterval: (fn, ms) => {
      if (!Number.isFinite(ms)) throw new Error(`HarnessClock.setInterval: bad delay ${ms}`);
      const intervalMs = Math.max(1, ms);
      return scheduleEntry(state, fn, state.now + intervalMs, intervalMs);
    },
    clearInterval: (handle) => removeEntry(state, handle),
  };
}

export function createHarnessClock(
  args: CreateHarnessClockArgs = {}
): HarnessClockBundle {
  const state: HarnessClockState = {
    now: args.startMs ?? 0,
    nextId: 1,
    entries: new Map<number, TimerEntry>(),
  };
  return { clock: createClock(state), timers: createTimers(state) };
}
