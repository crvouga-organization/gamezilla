export type Deferred<T> = {
  readonly load: () => Promise<T>;
  readonly peek: () => T | undefined;
};

const declared: (() => Promise<unknown>)[] = [];

export function registerDeferred(load: () => Promise<unknown>): void {
  declared.push(load);
}

const DEFERRED_DOWNLOAD_ERROR =
  /^(?:Failed to fetch dynamically imported module\b|error loading dynamically imported module\b|Importing a module script failed\b|Unable to preload CSS for\b|Loading (?:CSS )?chunk\b|ChunkLoadError\b)/i;

export function isDeferredDownloadError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'ChunkLoadError' ||
      DEFERRED_DOWNLOAD_ERROR.test(error.message))
  );
}

type RetryPause = (ms: number) => Promise<void>;
const retryPause: { current: RetryPause | undefined } = { current: undefined };

export function setDeferredRetryPause(pause: RetryPause | undefined): void {
  retryPause.current = pause;
}

const RETRY_PAUSES_MS = [250, 1_000] as const;
const givenUp = new WeakSet<object>();

function isWorthRetrying(error: unknown): boolean {
  return (
    isDeferredDownloadError(error) &&
    !(error instanceof Error && givenUp.has(error))
  );
}

async function downloadPersistently<T>(
  load: () => Promise<T>,
  pause: RetryPause
): Promise<T> {
  for (const ms of RETRY_PAUSES_MS) {
    try {
      return await load();
    } catch (error: unknown) {
      if (!isWorthRetrying(error)) throw error;
      await pause(ms);
    }
  }
  try {
    return await load();
  } catch (error: unknown) {
    if (error instanceof Error) givenUp.add(error);
    throw error;
  }
}

export function downloadDeferred<T>(load: () => Promise<T>): Promise<T> {
  const pause = retryPause.current;
  return pause === undefined ? load() : downloadPersistently(load, pause);
}

export function deferredModule<T>(load: () => Promise<T>): Deferred<T> {
  let loaded: { readonly value: T } | undefined;
  let pending: Promise<T> | undefined;
  const once = (): Promise<T> => {
    if (loaded !== undefined) return Promise.resolve(loaded.value);
    pending ??= downloadDeferred(load).then(
      (value) => {
        loaded = { value };
        return value;
      },
      (error: unknown) => {
        pending = undefined;
        throw error;
      }
    );
    return pending;
  };
  registerDeferred(once);
  return { load: once, peek: () => loaded?.value };
}

const PREFETCH_DEPTH = 16;

export async function prefetchDeferred(): Promise<void> {
  let next = 0;
  for (let pass = 0; pass < PREFETCH_DEPTH && next < declared.length; pass++) {
    const batch = declared.slice(next);
    next = declared.length;
    await Promise.allSettled(batch.map((load) => load()));
  }
}
