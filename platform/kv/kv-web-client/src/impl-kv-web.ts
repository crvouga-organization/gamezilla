import { hotAssert } from '@platform/assert-shared/hot-asserts';
import { assert } from '@platform/assert-shared/singleton';
import { deviceStorageArea } from '@platform/browser-client/web-storage-area';
import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import type { StorageAreaPort } from '@platform/browser-shared/storage-area';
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
  private readonly inTurn: StorageAreaTx;
  private snapshot: PendingSnapshot | undefined;
  private changes = 0;
  private readonly queuedReads = new Map<Keyword, Promise<KvRecord | null>>();

  constructor(
    private readonly prefix = '',
    private readonly area: StorageAreaPort = deviceStorageArea,
    private readonly page: Pick<PageLifecycle, 'onReturn'> | null = null
  ) {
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

  private change<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.enqueue(fn);
    this.changes += 1;
    const settled = (): void => {
      this.changes -= 1;
      assert.ok(this.changes >= 0, 'a kv change settles once');
    };
    run.then(settled, settled);
    return run;
  }

  peek(key: Keyword): KvRecord | null | undefined {
    return this.changes === 0 ? this.inTurn.peek(key) : undefined;
  }

  async get(key: Keyword): Promise<KvRecord | null> {
    assertKvKey(key);
    const queued = this.queuedReads.get(key);
    if (queued) return structuredClone(await queued);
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
      return this.change(() => this.inTurn.put(key, value));
    if (this.snapshot?.key === key) {
      this.snapshot.value = value;
      return this.snapshot.done;
    }
    const batch: PendingSnapshot = {
      key,
      value,
      done: this.change(() => {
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
    return this.change(() => this.inTurn.zap(key));
  }

  async tx<T>(fn: (tx: Kv) => Promise<T>): Promise<T> {
    this.queuedReads.clear();
    return this.change(() => fn(this.inTurn));
  }

  sizes(): ReadonlyMap<string, number> {
    const found = new Map<string, number>();
    for (const stored of this.area.keys()) {
      if (!stored.startsWith(this.prefix)) continue;
      const value = this.area.get(stored);
      if (value !== null)
        found.set(
          stored.slice(this.prefix.length),
          stored.length + value.length
        );
    }
    return found;
  }

  onChangeElsewhere(key: Keyword, hear: () => void): () => void {
    assertKvKey(key);
    const stops = [
      this.area.onChangeElsewhere((changed) => {
        if (changed === this.prefix + key) hear();
      }),
      this.page?.onReturn((isRestored) => {
        if (isRestored) hear();
      }),
    ];
    return () => {
      for (const stop of stops) stop?.();
    };
  }
}
