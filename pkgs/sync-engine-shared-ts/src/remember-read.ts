import { getRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';

const READS = new WeakMap<object, Map<string, Promise<unknown>>>();

function bucketFor(tx: object): Map<string, Promise<unknown>> {
  const store = getRequestReadScope(tx) ?? tx;
  const existing = READS.get(store);
  if (existing !== undefined) return existing;
  const created = new Map<string, Promise<unknown>>();
  READS.set(store, created);
  return created;
}

export function forgetReads(tx: object): void {
  READS.delete(getRequestReadScope(tx) ?? tx);
}

export function rememberRead<T>(
  tx: object,
  key: string,
  load: () => Promise<T>,
  accept: (value: unknown) => value is T
): Promise<T> {
  const bucket = bucketFor(tx);
  const existing = bucket.get(key);
  if (existing !== undefined) {
    return existing.then((value: unknown) => {
      if (accept(value)) return value;
      throw new Error(`remembered read ${key} changed shape`);
    });
  }
  const promise = load();
  void promise.catch(() => undefined);
  bucket.set(key, promise);
  return promise;
}
