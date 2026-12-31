import { assert } from '@platform/assert-shared/singleton';
import { objectSize } from './helpers';
import type { ObjectStore, StoredObject } from './interface';
import { assertLogicalObjectKey } from './namespace-guard';

function normalizeObjectStorePrefix(prefix: string): string {
  if (prefix.length === 0) {
    throw new Error('ObjectStoreWithPrefix: prefix must be non-empty');
  }
  return prefix.endsWith('/') ? prefix : `${prefix}/`;
}

function joinObjectStorePrefixes(left: string, right: string): string {
  return normalizeObjectStorePrefix(
    `${left}${normalizeObjectStorePrefix(right)}`
  );
}

export class ObjectStoreWithPrefix implements ObjectStore {
  private readonly prefix: string;

  constructor(
    private readonly inner: ObjectStore,
    prefix: string
  ) {
    assert.defined(inner, 'prefixed object store requires inner store');
    this.prefix = normalizeObjectStorePrefix(prefix);
  }

  private scopedKey(key: string): string {
    assertLogicalObjectKey(key);
    return `${this.prefix}${key}`;
  }

  get(key: string): Promise<StoredObject | null> {
    return this.inner.get(this.scopedKey(key));
  }

  size(key: string): Promise<number | null> {
    return objectSize(this.inner, this.scopedKey(key));
  }

  put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    expected?: string | null
  ): Promise<void> {
    return this.inner.put(this.scopedKey(key), bytes, contentType, expected);
  }

  head(key: string): Promise<boolean> {
    return this.inner.head(this.scopedKey(key));
  }

  delete(key: string): Promise<void> {
    return this.inner.delete(this.scopedKey(key));
  }

  deleteMany(keys: readonly string[]): Promise<void> {
    return this.inner.deleteMany(keys.map((key) => this.scopedKey(key)));
  }

  getUri(key: string): Promise<string | null> {
    return this.inner.getUri(this.scopedKey(key));
  }

  async listKeys(
    prefix = '',
    signal?: AbortSignal
  ): Promise<readonly string[]> {
    const scopedPrefix = `${this.prefix}${prefix}`;
    const keys = await this.inner.listKeys(scopedPrefix, signal);
    signal?.throwIfAborted();
    return keys.map((k) => k.slice(this.prefix.length));
  }

  withPrefix(subPrefix: string): ObjectStore {
    return new ObjectStoreWithPrefix(
      this.inner,
      joinObjectStorePrefixes(this.prefix, subPrefix)
    );
  }
}
