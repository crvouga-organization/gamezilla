import type { Timers } from '@libs/space-scenarios-harness-ts/resting-timers';

export type Travel = {
  readonly turn: () => Promise<void>;
  readonly wait: (ms: number) => Promise<void>;
  readonly underway: () => number;
  readonly waiting: () => number;
};

export function createTravel(timers: Timers): Travel {
  const state = { underway: 0, waiting: 0 };
  const pause = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      timers.setTimeout(resolve, ms);
    });
  return {
    turn: async () => {
      state.underway += 1;
      await pause(0);
      state.underway -= 1;
    },
    wait: async (ms) => {
      state.waiting += 1;
      await pause(ms);
      state.waiting -= 1;
    },
    underway: () => state.underway,
    waiting: () => state.waiting,
  };
}
