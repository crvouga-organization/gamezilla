import type { SeededRng } from '@platform/uuid-shared/seeded-rng';
import type { VirtualClock } from './clock';
import type { Decisions } from './decisions';
import type { Scheduler as VirtualScheduler } from './scheduler';
import { createScheduler as createVirtualSchedulerInner } from './scheduler';
import type { TraceRecorder } from './trace';

type TaskBody = () => void | Promise<void>;

export type Scheduler = {
  readonly virtual: boolean;
  readonly schedule: (task: TaskBody, atMs?: number) => { dispose(): void };
  readonly advance: (ms: number) => Promise<void>;
  readonly waitForIdle: () => Promise<void>;
  readonly starvedAdvances: () => number;
  readonly underlying: VirtualScheduler;
  readonly clock: VirtualClock;
};

export type CreateVirtualSchedulerOpts = {
  readonly clock: VirtualClock;
  readonly choiceRng?: SeededRng;
  readonly decisions?: Decisions;
  readonly trace?: TraceRecorder;
};

export function createVirtualScheduler(
  opts: CreateVirtualSchedulerOpts
): Scheduler {
  const underlying = createVirtualSchedulerInner(opts.clock, {
    ...(opts.choiceRng !== undefined ? { choiceRng: opts.choiceRng } : {}),
    ...(opts.decisions !== undefined ? { decisions: opts.decisions } : {}),
    ...(opts.trace !== undefined ? { trace: opts.trace } : {}),
  });

  return {
    virtual: true,
    clock: opts.clock,
    underlying,
    starvedAdvances: () => underlying.starvedAdvances(),
    schedule(task, atMs) {
      const handle = { disposed: false };
      const run = () => {
        if (handle.disposed) return;
        return task();
      };
      underlying.scheduleAt(atMs ?? opts.clock.now(), run, 'task', {
        cancelled: () => handle.disposed,
      });
      return {
        dispose() {
          handle.disposed = true;
        },
      };
    },
    async advance(ms) {
      await underlying.runFor(ms);
    },
    async waitForIdle() {
      await underlying.runFor(0);
    },
  };
}
