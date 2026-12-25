import type { ActorHost, ActorPort } from '@platform/actor-shared/actor';
import { envelope } from '@platform/actor-shared/actor-protocol';
import { frameCadence } from '@platform/clock-shared/frame-cadence';
import type { Clock, Timers } from '@platform/clock-shared/types';

export type Paint = {
  request: (draw: (at: number) => void) => number;
  cancel: (handle: number) => void;
};

const MAX_PER_FRAME = 24;
const DELIVERY_MS = 1;
const MAX_QUEUED = 2048;
const SUSPENDED_MS = 80;
const RECOVERY_FRAMES = 24;

function pressure(set: (value: boolean) => void) {
  let last: number | undefined;
  let slow = 0;
  let stable = 0;
  let missed = frameCadence();
  let constrained = false;
  function sample(at: number) {
    const gap = last === undefined ? 0 : at - last;
    last = at;
    if (!(gap > 0)) return;
    if (missed(gap) > 0) {
      stable = 0;
      slow++;
      if (!constrained && (slow >= 2 || gap >= 50)) {
        constrained = true;
        set(true);
      }
    } else {
      slow = 0;
      if (constrained && ++stable >= RECOVERY_FRAMES) {
        constrained = false;
        set(false);
      }
    }
  }
  function reset() {
    if (constrained) set(false);
    constrained = false;
    last = undefined;
    slow = 0;
    stable = 0;
    missed = frameCadence();
  }
  return { sample, reset, constrained: () => constrained };
}

type Options = {
  frame: Paint;
  clock: Clock;
  timers: Timers;
  background: ReadonlySet<string>;
  setPressure: (value: boolean) => void;
};

function budget(clock: Clock, resume: () => void) {
  let applying = false;
  let spent = 0;
  let count = 0;
  let overBudget = 0;
  let worstMs = 0;
  function charge(start: number) {
    const cost = clock.now() - start;
    spent += cost;
    worstMs = Math.max(worstMs, cost);
    if (cost >= DELIVERY_MS) overBudget++;
  }
  function deliver(receive: (value: unknown) => void, value: unknown) {
    const start = clock.now();
    count++;
    const kind = envelope(value)?.kind;
    applying = kind === 'result' || kind === 'event' || kind === 'failure';
    try {
      receive(value);
    } finally {
      if (applying) {
        queueMicrotask(() =>
          queueMicrotask(() => {
            charge(start);
            applying = false;
            resume();
          })
        );
      } else charge(start);
    }
  }
  return {
    deliver,
    room: () => !applying && count < MAX_PER_FRAME && spent < DELIVERY_MS,
    reset() {
      spent = 0;
      count = 0;
    },
    inspect: () => ({ overBudget, worstMs }),
  };
}

function pump(options: Options, drain: () => boolean) {
  const { frame, timers } = options;
  const activity = pressure(options.setPressure);
  let handle: number | undefined;
  let timeout: unknown;
  let tail = 0;
  let closed = false;
  const tick = {
    paint(at: number) {
      handle = undefined;
      timers.clearTimeout(timeout);
      timeout = undefined;
      activity.sample(at);
      tail--;
      const more = drain();
      if (
        more ||
        tail > 0 ||
        (activity.constrained() && tail > -RECOVERY_FRAMES)
      )
        schedule(more);
      else activity.reset();
    },
    suspended() {
      timeout = undefined;
      activity.reset();
      if (drain()) schedule(true);
    },
  };
  function schedule(queued: boolean) {
    if (closed) return;
    handle ??= frame.request(tick.paint);
    if (queued && timeout === undefined)
      timeout = timers.setTimeout(tick.suspended, SUSPENDED_MS);
  }
  return {
    start(queued: boolean) {
      tail = RECOVERY_FRAMES + 1;
      schedule(queued);
    },
    constrained: activity.constrained,
    dispose() {
      closed = true;
      if (handle !== undefined) frame.cancel(handle);
      timers.clearTimeout(timeout);
    },
  };
}

type Staged = {
  port: Pending;
  receive: (value: unknown) => void;
  value: unknown;
};
type Pending = Set<Staged>;
function deliveryQueue(options: Options) {
  const queue: Pending = new Set();
  const slice = budget(options.clock, runAvailable);
  let deferred = 0;
  let peak = 0;
  function runAvailable() {
    for (const item of queue) {
      if (!slice.room()) break;
      queue.delete(item);
      item.port.delete(item);
      slice.deliver(item.receive, item.value);
    }
  }
  function drain() {
    slice.reset();
    runAvailable();
    return queue.size > 0;
  }
  const frames = pump(options, drain);
  function accept(
    port: Pending,
    receive: (value: unknown) => void,
    value: unknown
  ) {
    if (!queue.size && slice.room()) slice.deliver(receive, value);
    else {
      if (queue.size >= MAX_QUEUED) return false;
      const task = { port, receive, value };
      port.add(task);
      queue.add(task);
      deferred++;
      peak = Math.max(peak, queue.size);
    }
    frames.start(queue.size > 0);
    return true;
  }
  return {
    accept,
    start: () => frames.start(false),
    cancel(port: Pending) {
      for (const task of port) queue.delete(task);
      port.clear();
    },
    dispose() {
      frames.dispose();
      queue.clear();
    },
    inspect: () => ({
      deferred,
      peak,
      ...slice.inspect(),
      pending: queue.size,
      constrained: frames.constrained(),
    }),
  };
}

export function actorDelivery(options: Options) {
  const queue = deliveryQueue(options);
  let closed = false;
  function wrap(port: ActorPort): ActorPort {
    const pending: Pending = new Set();
    let stopped = false;
    queue.start();
    return {
      ...port,
      listen(receive, fail) {
        port.listen((value) => {
          if (closed || stopped) return;
          if (!queue.accept(pending, receive, value))
            fail(new Error('Background delivery queue full'));
        }, fail);
      },
      close() {
        stopped = true;
        queue.cancel(pending);
        port.close();
      },
    };
  }
  function pace(host: ActorHost): ActorHost {
    return (name) => {
      if (closed) return null;
      const port = host(name);
      if (!port || !options.background.has(name)) return port;
      return wrap(port);
    };
  }
  function dispose() {
    closed = true;
    queue.dispose();
  }
  return { pace, dispose, inspect: queue.inspect };
}
