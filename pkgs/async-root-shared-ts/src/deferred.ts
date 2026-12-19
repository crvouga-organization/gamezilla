export type Deferred<T> = {
  readonly load: () => Promise<T>;
  readonly peek: () => T | undefined;
};

const declared: (() => Promise<unknown>)[] = [];

export function registerDeferred(load: () => Promise<unknown>): void {
  declared.push(load);
}

export function deferredModule<T>(load: () => Promise<T>): Deferred<T> {
  let loaded: { readonly value: T } | undefined;
  let pending: Promise<T> | undefined;
  const once = (): Promise<T> => {
    if (loaded !== undefined) return Promise.resolve(loaded.value);
    pending ??= load().then(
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

const DEFERRED_DOWNLOAD_ERROR =
  /^(?:Failed to fetch dynamically imported module\b|error loading dynamically imported module\b|Importing a module script failed\b|Unable to preload CSS for\b|Loading (?:CSS )?chunk\b|ChunkLoadError\b)/i;

export function isDeferredDownloadError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'ChunkLoadError' ||
      DEFERRED_DOWNLOAD_ERROR.test(error.message))
  );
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
