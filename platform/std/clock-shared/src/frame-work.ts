import { foregroundInput } from './foreground-work';
import { refreshRate } from './frame-cadence';
import type { Paint, Timers } from './types';

type Sample = (at: number | undefined) => boolean;
type Job = {
  run: () => void;
  kind: 'refresh' | 'initial' | 'background';
  checkpoints: 0 | 1 | 2;
};
type Entry = { job: Job; after: number };

const queues = new WeakMap<Paint, ReturnType<typeof createQueue>>();
const MAX_JOBS = 24;
const SUSPENDED_MS = 80;

export function frameWork(frame: Paint, timers: Timers, now: () => number) {
  let queue = queues.get(frame);
  if (!queue) {
    queue = createQueue(frame, timers, now);
    queues.set(frame, queue);
  }
  return queue;
}

function costs(targetMs = 1) {
  let samples = 0;
  let overBudget = 0;
  let worstMs = 0;
  return {
    add(ms: number) {
      samples++;
      if (ms >= targetMs) overBudget++;
      worstMs = Math.max(worstMs, ms);
    },
    inspect: () => ({
      samples,
      overBudget,
      worstMs,
      withinTarget: samples === 0 ? null : overBudget * 20 <= samples,
    }),
  };
}

function allowance() {
  const display = costs();
  const background = costs(0.5);
  const callback = costs(0.5);
  const downstream = costs(0.5);
  let exhausted = 0;
  const rate = refreshRate();
  let previous: number | undefined;
  let count = 0;
  let spent = 0;
  function reset(at: number | undefined) {
    if (at !== undefined && previous !== undefined) rate.missed(at - previous);
    previous = at;
    spent = 0;
    count = 0;
  }
  function limit(limited = foregroundInput()?.limited()) {
    const hz = rate.hz();
    const target = hz === 120 ? 0.5 : hz === 90 ? 2 / 3 : 1;
    return limited ? target * 0.5 : target;
  }
  function room() {
    if (!count) return true;
    const limited = foregroundInput()?.limited();
    return spent < limit(limited) && count < (limited ? 6 : MAX_JOBS);
  }
  return {
    reset,
    room,
    remaining: () => Math.min(0.45, limit() - spent),
    inspect: () => ({
      callback: callback.inspect(),
      downstream: downstream.inspect(),
      exhausted,
      hz: rate.hz(),
      display: display.inspect(),
      background: background.inspect(),
    }),
    charge(kind: Job['kind'], ms: number, sync: number) {
      callback.add(sync);
      downstream.add(Math.max(0, ms - sync));
      const budget = limit();
      if (spent <= budget && spent + ms > budget) exhausted++;
      const metrics = kind === 'background' ? background : display;
      metrics.add(ms);
      spent += ms;
      count++;
    },
  };
}

function jobs() {
  const visible = new Set<Entry>();
  const background = new Set<Entry>();
  let preferVisible = true;
  function take(turn: number, allowBackground: boolean) {
    const head = visible.values().next().value;
    const ready = head && head.after <= turn;
    const canBackground = allowBackground && background.size > 0;
    if (!ready && !canBackground) return undefined;
    const lane =
      ready && (preferVisible || !canBackground) ? visible : background;
    const entry = lane.values().next().value;
    if (!entry) return;
    lane.delete(entry);
    preferVisible = lane === background;
    return entry.job;
  }
  return {
    take,
    add(entry: Entry) {
      const lane = entry.job.kind === 'background' ? background : visible;
      lane.add(entry);
      return () => lane.delete(entry);
    },
    pending: (allowBackground: boolean) =>
      visible.size > 0 || (allowBackground && background.size > 0),
    hasBackground: () => background.size > 0,
  };
}

function paintPulse(frame: Paint, timers: Timers, draw: (at?: number) => void) {
  const observers = new Set<Sample>();
  let handle: number | undefined;
  let fallback: unknown;
  function cancel() {
    if (handle === undefined) return;
    frame.cancel(handle);
    handle = undefined;
    timers.clearTimeout(fallback);
  }
  function tick(at?: number) {
    cancel();
    for (const sample of observers) if (!sample(at)) observers.delete(sample);
    draw(at);
  }
  function schedule(pending: boolean) {
    if (!observers.size && !pending) {
      cancel();
      return;
    }
    if (handle !== undefined) return;
    handle = frame.request(tick);
    fallback = timers.setTimeout(() => tick(), SUSPENDED_MS);
  }
  return { schedule, observers };
}

function executor(
  now: () => number,
  charge: ReturnType<typeof allowance>['charge'],
  resume: () => void
) {
  let running = false;
  function run(job: Job) {
    const start = now();
    running = true;
    let sync = 0;
    function finish() {
      charge(job.kind, job.checkpoints ? now() - start : sync, sync);
      running = false;
    }
    function checkpoint() {
      finish();
      resume();
    }
    try {
      job.run();
    } finally {
      sync = now() - start;
      if (job.checkpoints === 2)
        queueMicrotask(() => queueMicrotask(checkpoint));
      else if (job.checkpoints === 1) queueMicrotask(checkpoint);
      else finish();
    }
  }
  return { run, busy: () => running };
}

function canRunImmediately(job: Job) {
  if (job.kind === 'initial') return true;
  return job.kind === 'background' && !foregroundInput()?.limited();
}

function subscribe(pulse: ReturnType<typeof paintPulse>, schedule: () => void) {
  return (sample: Sample) => {
    pulse.observers.add(sample);
    schedule();
    return () => {
      pulse.observers.delete(sample);
      schedule();
    };
  };
}

function isForegroundHeld(): boolean {
  return foregroundInput()?.held() === true;
}

function holdWatcher(
  pulse: ReturnType<typeof paintPulse>,
  queue: ReturnType<typeof jobs>
) {
  let unwatch: (() => void) | undefined;
  return () => {
    if (unwatch !== undefined) return;
    const input = foregroundInput();
    if (!input?.onRelease) return;
    unwatch = input.onRelease(() => {
      unwatch?.();
      unwatch = undefined;
      pulse.schedule(queue.pending(true));
    });
  };
}

function deadlineFor(now: () => number, budget: ReturnType<typeof allowance>) {
  return () => {
    const end = now() + budget.remaining();
    return () => now() >= end;
  };
}

function createQueue(frame: Paint, timers: Timers, now: () => number) {
  const queue = jobs();
  const budget = allowance();
  let turn = 0;
  const execute = executor(now, budget.charge, drain);
  let draining = false;
  const pulse = paintPulse(frame, timers, (at) => {
    turn++;
    budget.reset(at);
    drain();
  });
  const watchHold = holdWatcher(pulse, queue);
  function schedule() {
    if (draining || execute.busy()) return;
    const held = isForegroundHeld();
    if (held && queue.hasBackground()) watchHold();
    pulse.schedule(queue.pending(!held));
  }
  function drain() {
    if (draining || execute.busy()) return;
    draining = true;
    try {
      for (let i = 0; i < MAX_JOBS && !execute.busy() && budget.room(); i++) {
        const job = queue.take(turn, !isForegroundHeld());
        if (!job) break;
        execute.run(job);
      }
    } finally {
      draining = false;
      schedule();
    }
  }
  function submit(job: Job) {
    const idle = !execute.busy() && !queue.pending(!isForegroundHeld());
    if (idle && budget.room() && canRunImmediately(job)) {
      try {
        execute.run(job);
      } finally {
        schedule();
      }
      return undefined;
    }
    const after = job.kind === 'refresh' ? turn + 1 : turn;
    const remove = queue.add({ job, after });
    schedule();
    return () => {
      if (remove()) schedule();
    };
  }
  return {
    submit,
    observe: subscribe(pulse, schedule),
    inspect: budget.inspect,
    deadline: deadlineFor(now, budget),
  };
}

type Step = (shouldYield: () => boolean) => boolean;
type Work = ReturnType<typeof frameWork>;

function frameError(reason: unknown, message: string): Error {
  return reason instanceof Error
    ? reason
    : new Error(message, { cause: reason });
}

export function runFrameSlices(work: Work, signal: AbortSignal, step: Step) {
  return new Promise<void>((resolve, reject) => {
    let remove: (() => void) | undefined;
    function cancel() {
      remove?.();
      reject(frameError(signal.reason, 'Frame work cancelled'));
    }
    if (signal.aborted) {
      cancel();
      return;
    }
    const job: Job = {
      kind: 'background',
      checkpoints: 1,
      run() {
        try {
          const done = step(work.deadline());
          if (signal.aborted) return;
          if (!done) {
            remove = work.submit(job);
            return;
          }
          signal.removeEventListener('abort', cancel);
          resolve();
        } catch (error) {
          signal.removeEventListener('abort', cancel);
          reject(frameError(error, 'Frame work failed'));
        }
      },
    };
    signal.addEventListener('abort', cancel, { once: true });
    const initial = work.submit(job);
    if (initial) remove = initial;
  });
}
