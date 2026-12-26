import type { ActorHost, ActorPort } from '@platform/actor-shared/actor';
import { envelope } from '@platform/actor-shared/actor-protocol';
import { frameCadence } from '@platform/clock-shared/frame-cadence';
import { frameWork } from '@platform/clock-shared/frame-work';
import type { Clock, Timers } from '@platform/clock-shared/types';

export type Paint = {
  request: (draw: (at: number) => void) => number;
  cancel: (handle: number) => void;
};

const MAX_QUEUED = 2048;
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

type Pending = Set<{ cancel: () => void }>;

function monitor(
  options: Options,
  queue: ReturnType<typeof frameWork>,
  pending: Pending
) {
  const activity = pressure(options.setPressure);
  let tail = 0;
  let stop: (() => void) | undefined;

  function sample(at: number | undefined) {
    if (at !== undefined) {
      activity.sample(at);
      tail--;
      if (
        pending.size ||
        tail > 0 ||
        (activity.constrained() && tail > -RECOVERY_FRAMES)
      )
        return true;
    }
    activity.reset();
    stop = undefined;
    return false;
  }

  function start() {
    tail = RECOVERY_FRAMES + 1;
    stop ??= queue.observe(sample);
  }

  return {
    start,
    constrained: activity.constrained,
    dispose() {
      stop?.();
      activity.reset();
    },
  };
}

function stage(
  queue: ReturnType<typeof frameWork>,
  pending: Pending,
  port: Pending,
  reply: { value: unknown; receive: (value: unknown) => void }
) {
  const kind = envelope(reply.value)?.kind;
  const applies = kind === 'result' || kind === 'event' || kind === 'failure';
  const entry = {
    forget() {
      pending.delete(entry);
      port.delete(entry);
    },
    cancel() {
      entry.forget();
      remove?.();
    },
  };
  const remove = queue.submit({
    kind: 'background',
    checkpoints: applies ? 2 : 0,
    run() {
      entry.forget();
      reply.receive(reply.value);
    },
  });
  if (!remove) return false;
  pending.add(entry);
  port.add(entry);
  return true;
}

function deliveryQueue(options: Options) {
  const { frame, timers, clock } = options;
  const queue = frameWork(frame, timers, clock.now);
  const pending: Pending = new Set();
  const activity = monitor(options, queue, pending);
  let deferred = 0;
  let peak = 0;
  function accept(
    port: Pending,
    receive: (value: unknown) => void,
    value: unknown
  ) {
    if (pending.size >= MAX_QUEUED) return false;
    activity.start();
    if (stage(queue, pending, port, { receive, value })) {
      deferred++;
      peak = Math.max(peak, pending.size);
    }
    return true;
  }
  return {
    accept,
    start: activity.start,
    cancel(port: Pending) {
      for (const entry of port) entry.cancel();
    },
    dispose() {
      activity.dispose();
      for (const entry of pending) entry.cancel();
    },
    inspect() {
      const { background, ...metrics } = queue.inspect();
      return {
        deferred,
        peak,
        ...background,
        ...metrics,
        pending: pending.size,
        constrained: activity.constrained(),
      };
    },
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
