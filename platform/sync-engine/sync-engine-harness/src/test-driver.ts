import type { Timers } from '@platform/clock-shared/types';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

export type HarnessTestDriver = {
  readonly clock: { now(): number };
  readonly scheduler: Session['scheduler']['underlying'];
  readonly timers: Timers;
  readonly now: () => number;
  readonly random: () => number;
  readonly runFor: (ms: number) => Promise<void>;
  readonly runUntil: (
    pred: () => boolean,
    opts?: { readonly maxVirtualMs?: number }
  ) => Promise<boolean>;
  readonly dispose: () => Promise<void>;
};

export async function createHarnessTestDriver(): Promise<HarnessTestDriver> {
  const session = await virtualTimeRuntime().open(0);
  const scheduler = session.scheduler.underlying;
  const timers = session.ports.timers;
  const clock = session.ports.clock;
  return {
    clock,
    scheduler,
    timers,
    now: () => clock.now(),
    random: () => 0,
    runFor: (ms) => scheduler.runFor(ms),
    runUntil: (pred, opts) => scheduler.runUntil(pred, opts),
    dispose: () => session.dispose(),
  };
}
