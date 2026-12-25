import type { Clock, Timers } from '@platform/clock-shared/types';
import type { Scheduler as VirtualScheduler } from '@platform/test-runtime-shared/scheduler';
import type { SeededRng } from '@platform/uuid-shared/seeded-rng';

export type SyncBootDeps = {
  readonly clock: Clock;
  readonly scheduler: VirtualScheduler;
  readonly timers: Timers;
  readonly rng: SeededRng;
};
