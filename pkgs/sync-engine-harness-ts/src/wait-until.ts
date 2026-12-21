import { waitQuiescence } from '@pkgs/harness-root-shared-ts/idle';
import type { Network } from '@pkgs/harness-root-shared-ts/network-state';
import type { Scheduler as VirtualScheduler } from '@pkgs/harness-root-shared-ts/scheduler';

import type { HarnessPollablePromise } from './decorate-harness-client';

type WaitUntilOptions = { readonly withinMs?: number };

export type UntilTarget =
  | (() => boolean | Promise<boolean>)
  | Promise<unknown>
  | HarnessPollablePromise<unknown>;

type WaitKit = {
  readonly seed: bigint;
  readonly scheduler: VirtualScheduler;
  readonly network: Network | { readonly held: () => readonly string[] };
};

type WaitUntilOpts = WaitUntilOptions & {
  readonly budgetMs?: number;
  readonly stepMs?: number;
};

function isHarnessPollable(
  value: unknown
): value is HarnessPollablePromise<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    '__harnessPoll' in value &&
    typeof value.__harnessPoll === 'function'
  );
}

async function targetReady(target: UntilTarget): Promise<boolean> {
  if (typeof target === 'function') {
    return Boolean(await target());
  }
  if (isHarnessPollable(target)) {
    return target.__harnessPoll();
  }
  return false;
}

function promiseSettledFlag(target: Promise<unknown>): {
  readonly done: () => boolean;
  readonly settled: Promise<unknown>;
} {
  let done = false;
  const settled = Promise.resolve(target).finally(() => {
    done = true;
  });
  return { done: () => done, settled };
}

type TargetWatch = {
  readonly ready: () => Promise<boolean>;
  readonly settle: () => Promise<void>;
};

function watchTarget(target: UntilTarget): TargetWatch {
  let awaitable: Promise<unknown> | null = null;
  let plainDone: (() => boolean) | null = null;
  if (typeof target !== 'function' && !isHarnessPollable(target)) {
    const flag = promiseSettledFlag(target);
    awaitable = flag.settled;
    plainDone = flag.done;
  } else if (typeof target !== 'function') {
    awaitable = target;
  }

  return {
    ready: () =>
      new Promise((resolve) => {
        if (plainDone !== null) {
          resolve(plainDone());
          return;
        }
        resolve(targetReady(target));
      }),
    settle: (): Promise<void> => {
      if (awaitable === null) return Promise.resolve();
      return awaitable.then(() => undefined);
    },
  };
}

function heldSummary(surface: WaitKit): readonly string[] {
  return [...surface.network.held()].sort();
}

export async function waitUntil(
  surface: WaitKit,
  target: UntilTarget,
  opts?: WaitUntilOpts
): Promise<number> {
  const withinMs = opts?.withinMs ?? opts?.budgetMs ?? 2_000;
  const stepMs = opts?.stepMs ?? 25;
  const { scheduler } = surface;
  const harnessClock = scheduler.clock;
  const start = harnessClock.now();
  const watch = watchTarget(target);

  if (await watch.ready()) {
    await watch.settle();
    return harnessClock.now();
  }

  const steps = Math.max(1, Math.ceil(withinMs / stepMs));
  for (let i = 0; i < steps; i += 1) {
    await scheduler.runFor(stepMs);
    await waitQuiescence();
    if (await watch.ready()) {
      await watch.settle();
      return harnessClock.now();
    }
    if (harnessClock.now() - start >= withinMs) break;
  }

  const held = heldSummary(surface);
  throw new Error(
    `waitUntil timed out seed=${surface.seed.toString(16)} now=${harnessClock.now()} ` +
      `withinMs=${withinMs} pendingEvents=${scheduler.pendingTaskCount()} ` +
      `held=${held.length > 0 ? held.join(',') : 'none'}`
  );
}
