import type { Timers } from '@platform/clock-shared/types';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { SyncHttpServerError } from './sync-http-server-error';

function transient(error: unknown): boolean {
  if (error instanceof HttpNetworkError) return true;
  if (error instanceof SyncHttpServerError) return true;
  return (
    error instanceof Error &&
    (error.name === 'HttpNetworkError' || error.name === 'SyncHttpServerError')
  );
}

export function createQueryNetworkRetry(timers: Timers, wake: () => void) {
  let timer: unknown = null;
  let failures = 0;
  let delay: number | null = null;
  const reset = (): void => {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
    failures = 0;
    delay = null;
  };
  return {
    reset,
    failed: (error: unknown): number | null => {
      if (!transient(error)) return null;
      if (timer !== null) return delay;
      delay = Math.min(1000 * 2 ** failures, 30_000);
      failures = Math.min(failures + 1, 5);
      timer = timers.setTimeout(() => {
        timer = null;
        wake();
      }, delay);
      return delay;
    },
  };
}

export type UntilReachable = (signal: AbortSignal) => Promise<void> | undefined;

export type UnpromptedReads = ReturnType<typeof createUnpromptedReads>;

type Scopes = 'all' | readonly string[];

type Reader = {
  readonly signal: () => AbortSignal;
  readonly ask: (scopes: Scopes) => void;
};

function createAskOnceReachable(
  untilReachable: UntilReachable | undefined,
  reader: Reader
): (scopes: Scopes) => void {
  let holding = false;
  const release = (): void => {
    holding = false;
  };
  return (scopes) => {
    if (holding) return;
    const reached = untilReachable?.(reader.signal());
    if (reached === undefined) {
      reader.ask(scopes);
      return;
    }
    holding = true;
    void reached.then(() => {
      release();
      reader.ask('all');
    }, release);
  };
}

export function createUnpromptedReads(
  options: {
    readonly timers: Timers;
    readonly untilReachable?: UntilReachable | undefined;
  },
  reader: Reader
) {
  const ask = createAskOnceReachable(options.untilReachable, reader);
  return {
    retry: createQueryNetworkRetry(options.timers, () => ask('all')),
    reconcile: ask,
  };
}
