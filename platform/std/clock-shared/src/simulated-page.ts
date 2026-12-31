import { assert } from '@platform/assert-shared/singleton';
import {
  type CreateHarnessFramesArgs,
  createHarnessFrames,
  type HarnessFrames,
} from './harness-frames';
import type { Timers } from './types';

export type PageState = 'shown' | 'hidden' | 'asleep';

type FrameCallback = Parameters<HarnessFrames['request']>[0];

type Args = Omit<CreateHarnessFramesArgs, 'timers'> & {
  readonly timers: Timers;
};

type Life = { state: PageState };

type Timer = {
  readonly setAt: number;
  readonly run: () => void;
  readonly stop: () => void;
};

type Picture = { readonly draw: FrameCallback; handle: number | null };

const HIDDEN_TIMERS_MS = 1_000;

const CLOCK_ERROR_MS = 1e-3;

function hiddenTurn(now: number, setAt: number): number {
  const turn = Math.round(now / HIDDEN_TIMERS_MS) * HIDDEN_TIMERS_MS;
  if (turn > now + CLOCK_ERROR_MS) return turn;
  const isNow = turn > now - CLOCK_ERROR_MS && setAt < now - CLOCK_ERROR_MS;
  return isNow ? now : turn + HIDDEN_TIMERS_MS;
}

function createLateTimers({ clock, timers }: Args, life: Life) {
  const late = new Map<Timer, number>();
  let wake: unknown = null;
  const mayRunFrom = ({ setAt }: Timer): number => {
    if (life.state === 'asleep') return Number.POSITIVE_INFINITY;
    const now = clock.now();
    return life.state === 'shown' ? now : hiddenTurn(now, setAt);
  };
  const steps = {
    plan(): void {
      if (wake !== null) timers.clearTimeout(wake);
      wake = null;
      const soonest = Math.min(...late.values());
      if (soonest === Number.POSITIVE_INFINITY) return;
      const wait = Math.max(0, soonest - clock.now());
      wake = timers.setTimeout(steps.runOne, wait);
    },
    runOne(): void {
      const now = clock.now() + CLOCK_ERROR_MS;
      const next = [...late].find(([, from]) => from <= now)?.[0];
      try {
        if (next !== undefined && late.delete(next)) next.run();
      } finally {
        steps.plan();
      }
    },
  };
  return {
    due: (timer: Timer): void => {
      if (life.state === 'shown' && late.size === 0) {
        timer.run();
        return;
      }
      late.set(timer, mayRunFrom(timer));
      steps.plan();
    },
    drop: (timer: Timer): void => {
      late.delete(timer);
    },
    stateChanged: (): void => {
      for (const timer of [...late.keys()]) late.set(timer, mayRunFrom(timer));
      steps.plan();
    },
  };
}

function createPageTimers(args: Args, life: Life) {
  const { clock, timers } = args;
  const late = createLateTimers(args, life);
  const active = new Map<unknown, Timer>();
  let last = 0;
  const keep = (
    start: (tick: () => void) => () => void,
    run: (id: number) => void
  ): number => {
    last += 1;
    const id = last;
    const timer: Timer = {
      setAt: clock.now(),
      run: () => run(id),
      stop: start(() => late.due(timer)),
    };
    active.set(id, timer);
    return id;
  };
  const clear = (handle: unknown): void => {
    const timer = active.get(handle);
    if (timer === undefined) return;
    active.delete(handle);
    timer.stop();
    late.drop(timer);
  };
  const pageTimers: Timers = {
    setTimeout: (run, ms) =>
      keep(
        (tick) => {
          const handle = timers.setTimeout(tick, ms);
          return () => timers.clearTimeout(handle);
        },
        (id) => {
          active.delete(id);
          run();
        }
      ),
    clearTimeout: clear,
    setInterval: (run, ms) =>
      keep((tick) => {
        const handle = timers.setInterval(tick, ms);
        return () => timers.clearInterval(handle);
      }, run),
    clearInterval: clear,
  };
  return { timers: pageTimers, stateChanged: late.stateChanged };
}

function createPageFrames(args: Args, life: Life) {
  const display = createHarnessFrames(args);
  const pictures = new Map<number, Picture>();
  let last = 0;
  const ask = (id: number, picture: Picture): void => {
    picture.handle = display.request((at) => {
      pictures.delete(id);
      picture.draw(at);
    });
  };
  const frames: HarnessFrames = {
    request: (draw) => {
      last += 1;
      const picture: Picture = { draw, handle: null };
      pictures.set(last, picture);
      if (life.state === 'shown') ask(last, picture);
      return last;
    },
    cancel: (id) => {
      const picture = pictures.get(id);
      if (picture === undefined) return;
      pictures.delete(id);
      if (picture.handle !== null) display.cancel(picture.handle);
    },
  };
  return {
    frames,
    stateChanged: (): void => {
      for (const [id, picture] of [...pictures]) {
        if (picture.handle !== null) display.cancel(picture.handle);
        picture.handle = null;
        if (life.state === 'shown') ask(id, picture);
      }
    },
  };
}

export type HarnessPage = {
  readonly timers: Timers;
  readonly frames: HarnessFrames;
  readonly state: () => PageState;
  readonly turn: (next: PageState) => void;
  readonly hear: (run: () => void) => void;
};

export function createHarnessPage(args: Args): HarnessPage {
  const life: Life = { state: 'shown' };
  const pageTimers = createPageTimers(args, life);
  const pageFrames = createPageFrames(args, life);
  const unheard = new Set<() => void>();
  return {
    timers: pageTimers.timers,
    frames: pageFrames.frames,
    state: () => life.state,
    turn: (next) => {
      assert.oneOf(
        next,
        ['shown', 'hidden', 'asleep'] as const,
        'a page is shown, hidden or asleep'
      );
      if (next === life.state) return;
      life.state = next;
      pageFrames.stateChanged();
      pageTimers.stateChanged();
      if (next === 'asleep') return;
      const heard = [...unheard];
      unheard.clear();
      for (const run of heard) run();
    },
    hear: (run) => {
      if (life.state === 'asleep') unheard.add(run);
      else run();
    },
  };
}
