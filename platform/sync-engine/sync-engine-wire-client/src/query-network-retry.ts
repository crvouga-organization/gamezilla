import type { Timers } from '@platform/clock-shared/types';
import type { QueryRetryNotice } from '@platform/sync-engine-shared/define-query';
import { SyncApiAuthError } from './sync-api-auth-error';
import { parseRateLimitRetryMs } from './sync-http-rate-limit-error';

const QUERY_RETRY_BASE_MS = 1_000;
const QUERY_RETRY_MAX_MS = 60_000;
const MAX_QUERY_RETRY_ATTEMPTS = 12;
const MIN_QUERY_RETRY_MS = 250;

function isFinal(error: unknown): boolean {
  return error instanceof SyncApiAuthError && error.reason !== 'expired';
}

function queryRetryDelayMs(
  failures: number,
  error: unknown,
  random: (() => number) | undefined
): number {
  const cap = Math.min(
    QUERY_RETRY_MAX_MS,
    QUERY_RETRY_BASE_MS * 2 ** Math.min(failures, 6)
  );
  const jittered =
    random === undefined ? cap : Math.floor(cap * (0.5 + 0.5 * random()));
  return Math.max(parseRateLimitRetryMs(error) ?? 0, jittered);
}

function createQueryNetworkRetry(
  timers: Timers,
  wake: () => void,
  random: (() => number) | undefined
) {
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
    succeeded: (withEverything: boolean): void => {
      if (withEverything || timer === null) reset();
    },
    failed: (error: unknown): number | null => {
      if (isFinal(error)) return null;
      if (timer !== null) return delay;
      if (failures >= MAX_QUERY_RETRY_ATTEMPTS) return null;
      delay = queryRetryDelayMs(failures, error, random);
      failures += 1;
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
  readonly check: () => void;
};

function createOnceReachable(
  untilReachable: UntilReachable | undefined,
  reader: Reader
): (read: () => void) => void {
  let holding = false;
  const release = (): void => {
    holding = false;
  };
  return (read) => {
    if (holding) return;
    const reached = untilReachable?.(reader.signal());
    if (reached === undefined) {
      read();
      return;
    }
    holding = true;
    void reached.then(() => {
      release();
      reader.check();
    }, release);
  };
}

export function createUnpromptedReads(
  options: {
    readonly timers: Timers;
    readonly untilReachable?: UntilReachable | undefined;
    readonly random?: (() => number) | undefined;
  },
  reader: Reader
) {
  const onceReachable = createOnceReachable(options.untilReachable, reader);
  return {
    retry: createQueryNetworkRetry(
      options.timers,
      () => onceReachable(reader.check),
      options.random
    ),
    reconcile: (scopes: Scopes) => onceReachable(() => reader.ask(scopes)),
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
            Math.max(MIN_QUERY_RETRY_MS, notice.retryAfterMs)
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
