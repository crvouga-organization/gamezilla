import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { ObjectStoreWithPrefix } from './impl-with-prefix';
import type { ObjectStore, StoredObject } from './interface';

export type LayeredObjectStoreOptions = {
  readonly primary: ObjectStore;
  readonly caches: readonly ObjectStore[];
  readonly now: () => number;
  readonly cacheTtlMs: number;
  readonly maxCacheBytes?: number;
  readonly staleOnError?: boolean;
  readonly onCacheFailure?: (error: unknown) => void;
};

type CachedObject = { readonly expiresAt: number };
type CachedListing = {
  readonly expiresAt: number;
  readonly keys: readonly string[];
};
type CacheProbe = {
  readonly fresh: StoredObject | null;
  readonly stale: StoredObject | null;
};

function stored(bytes: Uint8Array, contentType: string): StoredObject {
  const copy = bytes.slice();
  return {
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(copy);
        controller.close();
      },
    }),
    contentType,
    size: copy.byteLength,
  };
}

async function bytesOf(value: StoredObject): Promise<Uint8Array> {
  const buffer = await new Response(value.body).arrayBuffer();
  assert.nonNegativeInteger(
    buffer.byteLength,
    'layered object byte length must be non-negative'
  );
  return new Uint8Array(buffer, 0, buffer.byteLength);
}

class ObjectStoreImplLayered implements ObjectStore {
  private readonly objectExpiry = new Map<string, CachedObject>();
  private readonly listings = new Map<string, CachedListing>();
  private readonly maxCacheBytes: number;
  private readonly staleOnError: boolean;
  private changes = 0;

  constructor(private readonly options: LayeredObjectStoreOptions) {
    assert.defined(
      options.primary,
      'layered object store requires primary store'
    );
    assert.ok(
      typeof options.now === 'function',
      'layered object store requires clock function'
    );
    if (options.cacheTtlMs <= 0) throw new Error('cacheTtlMs must be positive');
    this.maxCacheBytes = options.maxCacheBytes ?? 8 * 1024 * 1024;
    this.staleOnError = options.staleOnError ?? false;
  }

  async get(key: string): Promise<StoredObject | null> {
    const known = this.objectExpiry.get(key);
    const fresh = known !== undefined && known.expiresAt > this.options.now();
    const probe = await this.probeCaches(
      key,
      fresh,
      this.staleOnError && known !== undefined
    );
    if (probe.fresh !== null) return probe.fresh;

    const changesBefore = this.changes;
    let authoritative: StoredObject | null;
    try {
      authoritative = await this.options.primary.get(key);
    } catch (error) {
      if (this.staleOnError && probe.stale !== null) return probe.stale;
      throw error;
    }
    if (authoritative === null) {
      await this.evict(key);
      return null;
    }
    if (authoritative.size > this.maxCacheBytes) return authoritative;

    const bytes = await bytesOf(authoritative);
    if (this.changes === changesBefore)
      await this.fillCaches(key, bytes, authoritative.contentType);
    return stored(bytes, authoritative.contentType);
  }

  async put(
    key: string,
    bytes: Uint8Array,
    contentType: string
  ): Promise<void> {
    await this.options.primary.put(key, bytes, contentType);
    this.noteChange();
    await this.fillCaches(key, bytes, contentType);
  }

  async head(key: string): Promise<boolean> {
    const known = this.objectExpiry.get(key);
    if (known !== undefined && known.expiresAt > this.options.now()) {
      for (const cache of this.options.caches) {
        if (await this.settleCache(() => cache.head(key), false)) return true;
      }
    }
    try {
      const exists = await this.options.primary.head(key);
      if (!exists) await this.evict(key);
      return exists;
    } catch (error) {
      if (this.staleOnError && known !== undefined) return true;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.options.primary.delete(key);
    this.objectExpiry.delete(key);
    this.noteChange();
    await Promise.all(
      this.options.caches.map((cache) =>
        cache
          .delete(key)
          .catch((error: unknown) => this.reportCacheError(error))
      )
    );
  }

  async deleteMany(keys: readonly string[]): Promise<void> {
    await this.options.primary.deleteMany(keys);
    for (const key of keys) this.objectExpiry.delete(key);
    this.noteChange();
    await Promise.all(
      this.options.caches.map((cache) =>
        cache
          .deleteMany(keys)
          .catch((error: unknown) => this.reportCacheError(error))
      )
    );
  }

  async getUri(key: string): Promise<string | null> {
    const known = this.objectExpiry.get(key);
    if (known !== undefined && known.expiresAt > this.options.now()) {
      for (const cache of this.options.caches) {
        const uri = await this.settleCache(() => cache.getUri(key), null);
        if (uri !== null) return uri;
      }
    }
    return this.options.primary.getUri(key);
  }

  async listKeys(prefix = ''): Promise<readonly string[]> {
    const known = this.listings.get(prefix);
    if (known !== undefined && known.expiresAt > this.options.now())
      return known.keys;
    const changesBefore = this.changes;
    try {
      const keys = await this.options.primary.listKeys(prefix);
      if (this.changes === changesBefore)
        this.listings.set(prefix, {
          keys,
          expiresAt: this.options.now() + this.options.cacheTtlMs,
        });
      return keys;
    } catch (error) {
      if (this.staleOnError && known !== undefined) return known.keys;
      throw error;
    }
  }

  withPrefix(prefix: string): ObjectStore {
    return new ObjectStoreWithPrefix(this, prefix);
  }

  private async probeCaches(
    key: string,
    fresh: boolean,
    keepStale: boolean
  ): Promise<CacheProbe> {
    let stale: StoredObject | null = null;
    for (const cache of this.options.caches) {
      const value = await this.settleCache(() => cache.get(key), null);
      if (value === null) continue;
      if (fresh) return { fresh: value, stale };
      if (keepStale && stale === null) stale = value;
    }
    return { fresh: null, stale };
  }

  private async fillCaches(
    key: string,
    bytes: Uint8Array,
    contentType: string
  ): Promise<void> {
    if (bytes.byteLength > this.maxCacheBytes) {
      this.objectExpiry.delete(key);
      return;
    }
    await Promise.all(
      this.options.caches.map((cache) =>
        cache
          .put(key, bytes, contentType)
          .catch((error: unknown) => this.reportCacheError(error))
      )
    );
    this.objectExpiry.set(key, {
      expiresAt: this.options.now() + this.options.cacheTtlMs,
    });
  }

  private async evict(key: string): Promise<void> {
    this.objectExpiry.delete(key);
    await Promise.all(
      this.options.caches.map((cache) =>
        cache
          .delete(key)
          .catch((error: unknown) => this.reportCacheError(error))
      )
    );
  }

  private noteChange(): void {
    this.changes += 1;
    assert.positiveInteger(
      this.changes,
      'layered object store must count its own changes'
    );
    this.listings.clear();
  }

  private async settleCache<Result>(
    operation: () => Promise<Result>,
    fallback: Result
  ): Promise<Result> {
    try {
      return await operation();
    } catch (error) {
      this.reportCacheError(error);
      return fallback;
    }
  }

  private reportCacheError(error: unknown): void {
    this.options.onCacheFailure?.(error);
  }
}

export function createLayeredObjectStore(
  options: LayeredObjectStoreOptions
): ObjectStore {
  return new ObjectStoreImplLayered(options);
}
