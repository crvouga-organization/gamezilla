import { assert } from '@platform/assert-shared/singleton';
import { objectSize } from './helpers';
import type { ObjectStore, StoredObject } from './interface';

class LazyObjectStore implements ObjectStore {
  private pending: Promise<ObjectStore> | undefined;

  constructor(private readonly load: () => Promise<ObjectStore>) {}

  private store(): Promise<ObjectStore> {
    assert.ok(
      typeof this.load === 'function',
      'lazy object store requires loader function'
    );
    this.pending ??= this.load().catch((error: unknown) => {
      this.pending = undefined;
      throw error;
    });
    return this.pending;
  }

  async get(key: string): Promise<StoredObject | null> {
    return (await this.store()).get(key);
  }
  async size(key: string): Promise<number | null> {
    return objectSize(await this.store(), key);
  }
  async put(key: string, bytes: Uint8Array, contentType: string) {
    return (await this.store()).put(key, bytes, contentType);
  }
  async head(key: string) {
    return (await this.store()).head(key);
  }
  async delete(key: string) {
    return (await this.store()).delete(key);
  }
  async deleteMany(keys: readonly string[]) {
    return (await this.store()).deleteMany(keys);
  }
  async getUri(key: string) {
    return (await this.store()).getUri(key);
  }
  async listKeys(prefix?: string, signal?: AbortSignal) {
    return (await this.store()).listKeys(prefix, signal);
  }
  withPrefix(prefix: string): ObjectStore {
    if (!prefix) throw new Error('Object store prefix must be non-empty');
    return lazyObjectStore(async () => (await this.store()).withPrefix(prefix));
  }
}

export function lazyObjectStore(load: () => Promise<ObjectStore>): ObjectStore {
  return new LazyObjectStore(load);
}
