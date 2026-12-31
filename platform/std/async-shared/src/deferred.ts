import { installAfresh, perInstall } from '@platform/cache-shared/fresh-start';

export type Deferred<T> = {
  readonly load: () => Promise<T>;
  readonly peek: () => T | undefined;
};

export type Delivery = {
  readonly bring: <T>(
    fetchPart: () => Promise<T>,
    wanted: () => Promise<T>
  ) => Promise<T>;
};

type Route = { readonly delivery: Delivery; readonly onTheWay: Set<object> };

const route: { current: Route | undefined } = { current: undefined };

export function deliverPartsThrough(delivery: Delivery): () => void {
  const before = route.current;
  const goBack = installAfresh();
  route.current = { delivery, onTheWay: new Set() };
  return () => {
    route.current = before;
    goBack();
  };
}

const declared: (() => Promise<unknown>)[] = [];
const arriving = perInstall(() => new Set<Promise<unknown>>());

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

function downloadDeferred<T>(load: () => Promise<T>): Promise<T> {
  const pause = retryPause.current;
  return pause === undefined ? load() : downloadPersistently(load, pause);
}

function noted<T>(arrival: Promise<T>): Promise<T> {
  const others = arriving();
  const arrived = (): void => void others.delete(arrival);
  others.add(arrival);
  arrival.then(arrived, arrived);
  return arrival;
}

export function bringPart<T>(load: () => Promise<T>): Promise<T> {
  const { current } = route;
  if (current === undefined) return noted(downloadDeferred(load));
  const { delivery, onTheWay } = current;
  const part = {};
  onTheWay.add(part);
  return delivery
    .bring(() => {
      onTheWay.delete(part);
      return noted(load());
    }, load)
    .finally(() => onTheWay.delete(part));
}

export function partsUnderWay(): {
  readonly loading: number;
  readonly onTheWay: number;
} {
  return {
    loading: arriving().size,
    onTheWay: route.current?.onTheWay.size ?? 0,
  };
}

function createDeferred<T>(load: () => Promise<T>): Deferred<T> {
  let loaded: { readonly value: T } | undefined;
  let pending: Promise<T> | undefined;
  const once = (): Promise<T> => {
    if (loaded !== undefined) return Promise.resolve(loaded.value);
    pending ??= bringPart(load).then(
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
  return { load: once, peek: () => loaded?.value };
}

export function unlistedModule<T>(load: () => Promise<T>): Deferred<T> {
  const part = perInstall(() => createDeferred(load));
  return { load: () => part().load(), peek: () => part().peek() };
}

export function deferredModule<T>(load: () => Promise<T>): Deferred<T> {
  const part = unlistedModule(load);
  registerDeferred(part.load);
  return part;
}

export function expectSoon(load: () => Promise<unknown>): void {
  void load().catch((error: unknown) => {
    if (!isDeferredDownloadError(error)) throw error;
  });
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
