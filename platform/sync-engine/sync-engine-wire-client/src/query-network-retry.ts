import type { Timers } from '@platform/clock-shared/types';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type { QueryRetryNotice } from '@platform/sync-engine-shared/define-query';
import { SyncHttpServerError } from './sync-http-server-error';

function transient(error: unknown): boolean {
  if (error instanceof HttpNetworkError) return true;
  if (error instanceof SyncHttpServerError) return true;
  return (
    error instanceof Error &&
    (error.name === 'HttpNetworkError' || error.name === 'SyncHttpServerError')
  );
}

function createQueryNetworkRetry(timers: Timers, wake: () => void) {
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

export type QueryRetryOutcomes = ReturnType<typeof createQueryRetryOutcomes>;

type Listener = (notice: QueryRetryNotice | null) => void;
type NoticeObserver = (scope: string, notice: QueryRetryNotice | null) => void;

export function createQueryRetryOutcomes(
  timers: Timers,
  retry: (scope: string) => void,
  observe: NoticeObserver = () => undefined
) {
  const notices = new Map<string, QueryRetryNotice>();
  const listeners = new Map<string, Set<Listener>>();
  const pending = new Map<string, unknown>();
  const cancel = (scope: string): void => {
    const timer = pending.get(scope);
    if (timer !== undefined) timers.clearTimeout(timer);
    pending.delete(scope);
  };
  const publish = (scope: string, notice: QueryRetryNotice | null): void => {
    observe(scope, notice);
    for (const listener of listeners.get(scope) ?? []) listener(notice);
  };
  return {
    failed: (scope: string) => notices.has(scope),
    subscribe(scope: string, listener: Listener): () => void {
      const set = listeners.get(scope) ?? new Set<Listener>();
      set.add(listener);
      listeners.set(scope, set);
      listener(notices.get(scope) ?? null);
      return () => {
        set.delete(listener);
        if (set.size === 0) listeners.delete(scope);
      };
    },
    set(scope: string, notice: QueryRetryNotice | null): void {
      cancel(scope);
      if (notice === null) notices.delete(scope);
      else {
        notices.set(scope, notice);
        pending.set(
          scope,
          timers.setTimeout(
            () => {
              pending.delete(scope);
              retry(scope);
            },
            Math.max(1, notice.retryAfterMs)
          )
        );
      }
      publish(scope, notice);
    },
    remove(scope: string): void {
      cancel(scope);
      notices.delete(scope);
      listeners.delete(scope);
    },
    stop(): void {
      for (const scope of pending.keys()) cancel(scope);
    },
  };
}
