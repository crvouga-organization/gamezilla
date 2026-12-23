import type { HarnessClock } from '@platform/clock-shared/harness-clock';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Timers } from '@platform/clock-shared/types';
import type { HarnessIds } from './seeded-create-id';
import { createHarnessIds } from './seeded-create-id';

export type HarnessAdapters = HarnessIds & {
  readonly clock: HarnessClock;
  readonly timers: Timers;
};

export function createHarnessAdapters(args: {
  readonly seed: number | bigint | string;
  readonly startMs?: number;
}): HarnessAdapters {
  const { clock, timers } = createHarnessClock({
    ...(args.startMs !== undefined ? { startMs: args.startMs } : {}),
  });
  return { clock, timers, ...createHarnessIds(args.seed) };
}
