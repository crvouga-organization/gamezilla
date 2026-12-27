import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import type { Session } from '@platform/test-runtime-shared/runtime-types';

const NESTED_TIMERS_MS = 4;
const TIMERS_NEST_FREELY = 5;

type Turn = {
  readonly due: number;
  readonly run: () => void;
  readonly isTimer: boolean;
};

type Frozen = 'not' | 'timers' | 'everything';

class ScriptStopped extends Error {
  override readonly name = 'ScriptStopped';
}

export type ThreadHost = {
  readonly session: Session;
  readonly report: (error: unknown) => void;
};

type ThreadTimers = Timers & {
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
  readonly freeze: (what?: 'timers' | 'everything') => void;
  readonly thaw: (first?: () => void) => void;
  readonly keepBusy: (ms: number) => void;
  readonly busyFor: () => number;
  readonly touch: () => void;
  readonly untilItTouches: (run: () => void) => void;
  readonly keep: () => void;
  readonly isKept: () => boolean;
  readonly isOver: () => boolean;
  readonly isFrozen: () => boolean;
};

type Turns = {
  readonly add: (run: () => void, ms: number, isTimer?: boolean) => Turn;
  readonly drop: (turn: Turn) => void;
  readonly wakeAll: () => void;
  readonly state: {
    isOver: boolean;
    frozen: Frozen;
    busyUntil: number;
    depth: number;
  };
};

function createTurns({ session, report }: ThreadHost, name: string): Turns {
  const { clock } = session.ports;
  const { underlying } = session.scheduler;
  const waiting: Turn[] = [];
  const state: Turns['state'] = {
    isOver: false,
    frozen: 'not',
    busyUntil: 0,
    depth: 0,
  };
  const canRun = (): boolean =>
    !state.isOver &&
    state.frozen !== 'everything' &&
    clock.now() >= state.busyUntil;
  const takeTurn = async (): Promise<void> => {
    const at = waiting.findIndex(
      ({ isTimer }) => !isTimer || state.frozen === 'not'
    );
    const next = waiting[at];
    if (!canRun() || next === undefined || next.due > clock.now()) return;
    waiting.splice(at, 1);
    state.depth = 0;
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
    add: (run, ms, isTimer = false) => {
      const turn = { due: clock.now() + ms, run, isTimer };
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
      const depth = turns.state.depth + 1;
      const least = depth > TIMERS_NEST_FREELY ? NESTED_TIMERS_MS : 0;
      const due = now() + Math.max(least, ms);
      const aligned = Math.ceil(due / state.alignedTo) * state.alignedTo;
      const nested = (): void => {
        turns.state.depth = depth;
        run();
      };
      active.set(id, turns.add(nested, aligned - now(), true));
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

function createLeaving(): Pick<BrowserThread, 'touch' | 'untilItTouches'> {
  const leaving = { isWatched: false, hasTouched: false };
  return {
    touch: () => {
      if (!leaving.isWatched) return;
      if (leaving.hasTouched) throw new ScriptStopped('the page is left');
      leaving.hasTouched = true;
    },
    untilItTouches: (run) => {
      Object.assign(leaving, { isWatched: true, hasTouched: false });
      try {
        run();
      } catch (error: unknown) {
        if (!(error instanceof ScriptStopped)) throw error;
      } finally {
        leaving.isWatched = false;
      }
    },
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
  const memory = { isKept: false };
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
    freeze: (what = 'everything') => {
      state.frozen = what;
      for (const child of children) child.freeze(what);
    },
    thaw: (first) => {
      const beforeAllThatWaited = state.frozen === 'not' ? 0 : -clock.now();
      state.frozen = 'not';
      memory.isKept = false;
      if (first !== undefined) turns.add(first, beforeAllThatWaited);
      turns.wakeAll();
      for (const child of children) child.thaw();
    },
    busyFor: () => Math.max(0, state.busyUntil - clock.now()),
    keepBusy: (ms) => {
      state.busyUntil = Math.max(state.busyUntil, clock.now() + ms);
      turns.wakeAll();
    },
    ...createLeaving(),
    keep: () => {
      memory.isKept = true;
      thread.freeze();
    },
    isKept: () => memory.isKept && !state.isOver,
    isOver: () => state.isOver,
    isFrozen: () => state.frozen !== 'not',
  };
  parent?.adopt(thread);
  return thread;
}
