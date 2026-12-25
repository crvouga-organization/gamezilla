import { hotAssert } from '@platform/assert-shared/hot-asserts';
import { assert } from '@platform/assert-shared/singleton';
import { deviceStorageArea } from '@platform/browser-client/web-storage-area';
import type { StorageArea } from '@platform/browser-shared/storage-area';
import type { Keyword } from '@platform/keyword-shared/keyword';
import { assertKvRecord } from '@platform/kv-shared/assert-kv-record';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import { assertKvKey, StorageAreaTx } from './storage-area-tx';

type PendingSnapshot = {
  readonly key: Keyword;
  value: KvRecord;
  readonly done: Promise<void>;
};

export class KvImplWeb implements Kv {
  private chain: Promise<void> = Promise.resolve();
  private readonly inTurn: Kv;
  private snapshot: PendingSnapshot | undefined;
  private readonly queuedReads = new Map<Keyword, Promise<KvRecord | null>>();

  constructor(prefix = '', area: StorageArea = deviceStorageArea) {
    assert.ok(typeof prefix === 'string', 'a prefix is text');
    this.inTurn = new StorageAreaTx(prefix, area);
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    assert.ok(
      typeof fn === 'function',
      'kv queue operation must be a function'
    );
    this.snapshot = undefined;
    const run = this.chain.then(fn);
    this.chain = run.then(
      () => {},
      () => {}
    );
    return run;
  }

  async get(key: Keyword): Promise<KvRecord | null> {
    assertKvKey(key);
    const queued = this.queuedReads.get(key);
    if (queued) return structuredClone(await queued);
    // Share only reads that have not reached storage. Once the read starts,
    // even a caller in the next microtask must see other tabs' edits.
    const read = this.enqueue(() => {
      if (this.queuedReads.get(key) === read) this.queuedReads.delete(key);
      return this.inTurn.get(key);
    });
    this.queuedReads.set(key, read);
    return read;
  }

  async put(key: Keyword, value: KvRecord, mode?: 'coalesce'): Promise<void> {
    assertKvKey(key);
    assertKvRecord(hotAssert(), value, 'kv web put');
    this.queuedReads.clear();
    if (mode !== 'coalesce')
      return this.enqueue(() => this.inTurn.put(key, value));
    if (this.snapshot?.key === key) {
      this.snapshot.value = value;
      return this.snapshot.done;
    }
    // Queue immediately. The next operation closes this batch, as does
    // starting the write, even if storage subsequently throws.
    const batch: PendingSnapshot = {
      key,
      value,
      done: this.enqueue(() => {
        if (this.snapshot === batch) this.snapshot = undefined;
        return this.inTurn.put(key, batch.value);
      }),
    };
    this.snapshot = batch;
    return batch.done;
  }

  async zap(key: Keyword): Promise<void> {
    assertKvKey(key);
    this.queuedReads.clear();
    return this.enqueue(() => this.inTurn.zap(key));
  }

  async tx<T>(fn: (tx: Kv) => Promise<T>): Promise<T> {
    this.queuedReads.clear();
    return this.enqueue(() => fn(this.inTurn));
  }
}
