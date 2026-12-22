import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { waitQuiescence } from '@pkgs/harness-root-shared-ts/idle';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';

type Turn = { readonly due: number; readonly run: () => void };

export type ThreadHost = {
  readonly session: Session;
  readonly report: (error: unknown) => void;
};

export type ThreadTimers = Timers & {
  readonly alignTo: (ms: number) => void;
  readonly active: () => number;
};

export type BrowserThread = {
  readonly name: string;
  readonly timers: ThreadTimers;
  readonly later: (run: () => void, ms?: number) => void;
  readonly adopt: (child: BrowserThread) => void;
  readonly onEnd: (run: () => void) => void;
  readonly end: () => void;
  readonly freeze: () => void;
  readonly thaw: (first?: () => void) => void;
  readonly keepBusy: (ms: number) => void;
  readonly isOver: () => boolean;
  readonly isFrozen: () => boolean;
};

type Turns = {
  readonly add: (run: () => void, ms: number) => Turn;
  readonly drop: (turn: Turn) => void;
  readonly wakeAll: () => void;
  readonly state: { isOver: boolean; isFrozen: boolean; busyUntil: number };
};

function createTurns({ session, report }: ThreadHost, name: string): Turns {
  const { clock } = session.ports;
  const { underlying } = session.scheduler;
  const waiting: Turn[] = [];
  const state = { isOver: false, isFrozen: false, busyUntil: 0 };
  const canRun = (): boolean =>
    !state.isOver && !state.isFrozen && clock.now() >= state.busyUntil;
  const takeTurn = async (): Promise<void> => {
    const [next] = waiting;
    if (!canRun() || next === undefined || next.due > clock.now()) return;
    waiting.shift();
    try {
      next.run();
    } catch (error: unknown) {
      report(error);
    }
    await waitQuiescence();
  };
  const wake = ({ due }: Turn): void => {
    const soonest = Math.max(due, state.busyUntil, clock.now());
    underlying.scheduleAt(soonest, takeTurn, name, name);
  };
  return {
    state,
    add: (run, ms) => {
      const turn = { due: clock.now() + ms, run };
      const after = waiting.findIndex(({ due }) => due > turn.due);
      waiting.splice(after === -1 ? waiting.length : after, 0, turn);
      wake(turn);
      return turn;
    },
    drop: (turn) => {
      const at = waiting.indexOf(turn);
      if (at !== -1) waiting.splice(at, 1);
    },
    wakeAll: () => {
      for (const turn of waiting) wake(turn);
    },
  };
}

function createTimers(turns: Turns, now: () => number): ThreadTimers {
  const active = new Map<number, Turn>();
  const state = { last: 0, alignedTo: 1 };
  const steps = {
    arm(id: number, run: () => void, ms: number): void {
      assert.positive(state.alignedTo, 'timers keep a positive distance');
      const due = now() + Math.max(0, ms);
      const aligned = Math.ceil(due / state.alignedTo) * state.alignedTo;
      active.set(id, turns.add(run, aligned - now()));
    },
    repeat(id: number, run: () => void, ms: number): void {
      const tick = (): void => {
        steps.repeat(id, run, ms);
        run();
      };
      steps.arm(id, tick, ms);
    },
  };
  const nextId = (): number => {
    state.last += 1;
    return state.last;
  };
  const stop = (id: unknown): void => {
    if (typeof id !== 'number') return;
    const turn = active.get(id);
    if (turn !== undefined) turns.drop(turn);
    active.delete(id);
  };
  return {
    setTimeout: (run, ms) => {
      const id = nextId();
      const fire = (): void => {
        active.delete(id);
        run();
      };
      steps.arm(id, fire, ms);
      return id;
    },
    setInterval: (run, ms) => {
      const id = nextId();
      steps.repeat(id, run, ms);
      return id;
    },
    clearTimeout: stop,
    clearInterval: stop,
    alignTo: (ms) => {
      state.alignedTo = ms;
    },
    active: () => active.size,
  };
}

export function startThread(
  host: ThreadHost,
  name: string,
  parent: BrowserThread | null = null
): BrowserThread {
  const { clock } = host.session.ports;
  const turns = createTurns(host, name);
  const { state } = turns;
  const endings: (() => void)[] = [];
  const children = new Set<BrowserThread>();
  const thread: BrowserThread = {
    name,
    timers: createTimers(turns, () => clock.now()),
    later: (run, ms = 0) => {
      if (!state.isOver) turns.add(run, ms);
    },
    adopt: (child) => {
      children.add(child);
      child.onEnd(() => children.delete(child));
    },
    onEnd: (run) => {
      endings.push(run);
    },
    end: () => {
      if (state.isOver) return;
      state.isOver = true;
      for (const child of [...children]) child.end();
      for (const ending of endings.splice(0)) ending();
    },
    freeze: () => {
      state.isFrozen = true;
      for (const child of children) child.freeze();
    },
    thaw: (first) => {
      const beforeAllThatWaited = state.isFrozen ? -clock.now() : 0;
      state.isFrozen = false;
      if (first !== undefined) turns.add(first, beforeAllThatWaited);
      turns.wakeAll();
      for (const child of children) child.thaw();
    },
    keepBusy: (ms) => {
      state.busyUntil = Math.max(state.busyUntil, clock.now() + ms);
      turns.wakeAll();
    },
    isOver: () => state.isOver,
    isFrozen: () => state.isFrozen,
  };
  parent?.adopt(thread);
  return thread;
}
