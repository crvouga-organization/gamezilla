import { assert } from '@platform/assert-shared/singleton';

type Waiter = { readonly after: number; readonly resolve: () => void };

export type SweepWaiters = {
  readonly untilSwept: () => Promise<void>;
  readonly untilIdle: () => Promise<void>;
  readonly sweepEnded: () => void;
  readonly nothingToSweep: () => void;
};

export function createSweepWaiters(work: {
  readonly isPending: () => boolean;
  readonly isSweeping: () => boolean;
}): SweepWaiters {
  let sweepsDone = 0;
  let waiting: readonly Waiter[] = [];
  let untilNext: readonly (() => void)[] = [];
  const release = (upTo: number): void => {
    const ready = waiting.filter(({ after }) => after <= upTo);
    waiting = waiting.filter(({ after }) => after > upTo);
    for (const { resolve } of ready) resolve();
  };
  return {
    untilSwept: () => {
      const sweeps = Number(work.isSweeping()) + Number(work.isPending());
      if (sweeps === 0) return Promise.resolve();
      return new Promise((resolve) => {
        waiting = [...waiting, { after: sweepsDone + sweeps, resolve }];
      });
    },
    untilIdle: () => {
      if (!work.isSweeping()) return Promise.resolve();
      return new Promise((resolve) => {
        untilNext = [...untilNext, resolve];
      });
    },
    sweepEnded: () => {
      assert.ok(!work.isSweeping(), 'a sweep ends before its waiters go on');
      sweepsDone += 1;
      const idle = untilNext;
      untilNext = [];
      for (const resolve of idle) resolve();
      release(sweepsDone);
    },
    nothingToSweep: () => release(Number.POSITIVE_INFINITY),
  };
}
