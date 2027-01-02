import type { Clock, Timers } from './types';

type Defer = (run: () => void) => () => void;
type Input = {
  readonly hold: () => () => void;
  readonly interact: () => void;
  readonly limited: () => boolean;
  readonly held: () => boolean;
  readonly onRelease?: (run: () => void) => () => void;
};
const current: { defer?: Defer; input?: Input } = {};

export function foregroundInput() {
  return current.input;
}

export function whenForegroundIdle(run: () => void): () => void {
  if (current.defer) return current.defer(run);
  run();
  return () => undefined;
}

function idleQueue(timers: Timers) {
  const pending = new Set<() => void>();
  let timer: unknown;
  let paused = false;
  function schedule() {
    if (paused || !pending.size || timer !== undefined) return;
    timer = timers.setInterval(() => {
      const next = pending.values().next();
      if (next.done) return;
      pending.delete(next.value);
      if (!pending.size) clear();
      next.value();
    }, 32);
  }
  function clear() {
    if (timer !== undefined) timers.clearInterval(timer);
    timer = undefined;
  }
  function defer(run: () => void) {
    if (!paused && !pending.size) {
      run();
      return () => undefined;
    }
    const task = () => run();
    pending.add(task);
    schedule();
    return () => {
      pending.delete(task);
      if (!pending.size) clear();
    };
  }
  return {
    defer,
    pause(value: boolean) {
      paused = value;
      if (paused) clear();
      else schedule();
    },
    dispose() {
      clear();
      pending.clear();
    },
  };
}

function holdTracker(onChange: () => void) {
  const holds = new Set<object>();
  const releaseListeners = new Set<() => void>();
  return {
    held: () => holds.size > 0,
    hold() {
      const token = {};
      holds.add(token);
      onChange();
      return () => {
        if (!holds.delete(token)) return;
        onChange();
        if (holds.size === 0) {
          for (const run of [...releaseListeners]) run();
        }
      };
    },
    onRelease(run: () => void) {
      releaseListeners.add(run);
      return () => {
        releaseListeners.delete(run);
      };
    },
    clear() {
      holds.clear();
      releaseListeners.clear();
    },
  };
}

export function installForegroundWork(
  clock: Clock,
  timers: Timers,
  pressure: (limited: boolean) => void
) {
  if (current.defer) throw new Error('Foreground scheduler already installed');
  const idle = idleQueue(timers);
  current.defer = idle.defer;
  let limited = false;
  let disposed = false;
  let hidden = false;
  let slow = false;
  const tracker = holdTracker(() => update());
  const recent = recentInput(clock, timers, () => update());
  function update() {
    if (disposed) return;
    const next = recent.pending() || hidden || slow || tracker.held();
    if (next === limited) return;
    limited = next;
    idle.pause(limited);
    pressure(limited);
  }
  update();
  const work = {
    interact: recent.interact,
    hold: tracker.hold,
    hidden(value: boolean) {
      hidden = value;
      update();
    },
    slow(value: boolean) {
      slow = value;
      update();
    },
    limited: () => limited,
    held: tracker.held,
    onRelease: tracker.onRelease,
    dispose() {
      if (disposed) return;
      disposed = true;
      delete current.defer;
      delete current.input;
      idle.dispose();
      recent.dispose();
      tracker.clear();
      if (limited) pressure(false);
    },
  };
  current.input = work;
  return work;
}

function recentInput(clock: Clock, timers: Timers, update: () => void) {
  let until = clock.now() + 800;
  let alarm: unknown;
  const deadline = {
    check() {
      alarm = undefined;
      update();
    },
  };
  function pending() {
    const remaining = until - clock.now();
    if (remaining > 0 && alarm === undefined)
      alarm = timers.setTimeout(deadline.check, remaining);
    return remaining > 0;
  }
  return {
    pending,
    interact() {
      until = Math.max(until, clock.now() + 220);
      if (alarm === undefined) update();
    },
    dispose: () => timers.clearTimeout(alarm),
  };
}
