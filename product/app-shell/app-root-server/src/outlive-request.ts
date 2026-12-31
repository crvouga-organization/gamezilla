import type { Context } from 'hono';

export type WaitUntil = (work: Promise<unknown>) => void;

export function requestWaitUntil(
  c: Pick<Context, 'executionCtx'>
): WaitUntil | undefined {
  try {
    const background = c.executionCtx;
    return (work) => background.waitUntil(work);
  } catch {
    return undefined;
  }
}

export function followOnWork() {
  const started: Promise<PromiseSettledResult<void>[]>[] = [];
  const deferred: (() => Promise<void>)[] = [];
  return {
    start: (work: () => Promise<void>): void => {
      started.push(Promise.allSettled([work()]));
    },
    defer: (work: () => Promise<void>): void => {
      deferred.push(work);
    },
    settled: async (): Promise<void> => {
      const first = await Promise.all(started);
      const later = await Promise.all(
        deferred.map((work) => Promise.allSettled([(async () => work())()]))
      );
      for (const [outcome] of [...first, ...later])
        if (outcome?.status === 'rejected') throw outcome.reason;
    },
  };
}

export type FollowOns = ReturnType<typeof followOnWork>;

async function inTurn(
  first: () => Promise<void>,
  afterwards: () => Promise<void>
): Promise<void> {
  try {
    await first();
  } finally {
    await afterwards();
  }
}

export async function releaseAfterwards(args: {
  readonly waitUntil: WaitUntil | undefined;
  readonly followOns: FollowOns;
  readonly tellUntold: () => Promise<void>;
  readonly disconnect: () => Promise<void>;
}): Promise<void> {
  const { waitUntil, followOns, tellUntold, disconnect } = args;
  const closing = inTurn(
    () => inTurn(followOns.settled, tellUntold),
    disconnect
  );
  if (waitUntil === undefined) {
    await closing;
    return;
  }
  waitUntil(closing);
}
