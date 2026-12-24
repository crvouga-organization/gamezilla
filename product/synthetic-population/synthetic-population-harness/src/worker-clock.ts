import {
  createHarnessClock,
  type HarnessClock,
} from '@platform/clock-shared/harness-clock';
import type { Clock } from '@platform/clock-shared/types';

const timelines = new WeakMap<Clock, Clock>();

export function workerNow(base: Clock): number {
  return (timelines.get(base) ?? base).now();
}

export async function duringWorkerWindow(
  base: Clock,
  observe: (clock: HarnessClock) => Promise<void>
): Promise<void> {
  const { clock } = createHarnessClock({ startMs: workerNow(base) });
  timelines.set(base, clock);
  try {
    await observe(clock);
  } finally {
    const offset = clock.now() - base.now();
    timelines.set(base, { now: () => base.now() + offset });
  }
}
