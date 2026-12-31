import { assert } from '@platform/assert-shared/singleton';
import { ObjectStoreWithPrefix } from './impl-with-prefix';
import type { ObjectStore, StoredObject } from './interface';

type Entry = {
  readonly etag: string;
  readonly bytes: Uint8Array;
  readonly contentType: string;
};

export type ObjectStoreImplInMemoryOptions = {
  readonly onFault?: () => Error | null | undefined;
};

export class ObjectStoreImplInMemory implements ObjectStore {
  private revision = 0;
  private readonly store = new Map<string, Entry>();
  private fault: (() => Error | null | undefined) | null;
  private armedFault: Error | null = null;

  constructor(options?: ObjectStoreImplInMemoryOptions) {
    assert.ok(
      options?.onFault === undefined || typeof options.onFault === 'function',
      'onFault must be a function when provided'
    );
    this.fault = options?.onFault ?? null;
  }

  armFault(error: Error): void {
    assert.instanceOf(error, Error, 'armed fault must be an Error');
    this.armedFault = error;
  }

  private maybeThrow(): void {
    assert.defined(this.store, 'in-memory store map must be initialized');
    if (this.armedFault !== null) {
      const err = this.armedFault;
      this.armedFault = null;
      throw err;
    }
    if (this.fault !== null) {
      const err = this.fault();
      if (err != null) throw err;
    }
  }

  async get(key: string): Promise<StoredObject | null> {
    this.maybeThrow();
    const entry = this.store.get(key);
    if (entry === undefined) return null;
    const bytesCopy = entry.bytes.slice();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytesCopy);
        controller.close();
      },
    });
    return {
      etag: entry.etag,
      body: stream,
      contentType: entry.contentType,
      size: entry.bytes.byteLength,
    };
  }

  async put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    expected?: string | null
  ): Promise<void> {
    this.maybeThrow();
    if (
      expected !== undefined &&
      expected !== (this.store.get(key)?.etag ?? null)
    )
      throw new Error('Object changed before publication');
    assert.ok(
      Number.isSafeInteger(this.revision + 1),
      'object revision overflow'
    );
    this.store.set(key, {
      etag: String(++this.revision),
      bytes: Uint8Array.from(bytes),
      contentType,
    });
  }

  async head(key: string): Promise<boolean> {
    this.maybeThrow();
    return this.store.has(key);
  }

  async delete(key: string): Promise<void> {
    this.maybeThrow();
    this.store.delete(key);
  }

  async deleteMany(keys: readonly string[]): Promise<void> {
    for (const key of keys) await this.delete(key);
  }

  async getUri(key: string): Promise<string | null> {
    this.maybeThrow();
    const entry = this.store.get(key);
    if (entry === undefined) return null;
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function')
      return null;
    if (typeof Blob === 'undefined') return null;
    const ab = new ArrayBuffer(entry.bytes.byteLength);
    new Uint8Array(ab, 0, entry.bytes.byteLength).set(entry.bytes);
    const blob = new Blob([ab], { type: entry.contentType });
    return URL.createObjectURL(blob);
  }

  async listKeys(prefix = ''): Promise<readonly string[]> {
    this.maybeThrow();
    const keys = [...this.store.keys()].filter(
      (k) => prefix.length === 0 || k.startsWith(prefix)
    );
    return keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  withPrefix(prefix: string): ObjectStore {
    return new ObjectStoreWithPrefix(this, prefix);
  }
}
