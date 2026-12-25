import { hotAssert } from '@platform/assert-shared/hot-asserts';
import { assert } from '@platform/assert-shared/singleton';
import { deviceStorageArea } from '@platform/browser-client/web-storage-area';
import type { StorageArea } from '@platform/browser-shared/storage-area';
import type { Keyword } from '@platform/keyword-shared/keyword';
import { assertKvRecord } from '@platform/kv-shared/assert-kv-record';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import { assertKvKey, StorageAreaTx } from './storage-area-tx';

export class KvImplWeb implements Kv {
  private chain: Promise<void> = Promise.resolve();
  private readonly inTurn: Kv;

  constructor(prefix = '', area: StorageArea = deviceStorageArea) {
    assert.ok(typeof prefix === 'string', 'a prefix is text');
    this.inTurn = new StorageAreaTx(prefix, area);
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    assert.ok(
      typeof fn === 'function',
      'kv queue operation must be a function'
    );
    const run = this.chain.then(fn);
    this.chain = run.then(
      () => {},
      () => {}
    );
    return run;
  }

  async get(key: Keyword): Promise<KvRecord | null> {
    assertKvKey(key);
    return this.enqueue(() => this.inTurn.get(key));
  }

  async put(key: Keyword, value: KvRecord): Promise<void> {
    assertKvKey(key);
    assertKvRecord(hotAssert(), value, 'kv web put');
    return this.enqueue(() => this.inTurn.put(key, value));
  }

  async zap(key: Keyword): Promise<void> {
    assertKvKey(key);
    return this.enqueue(() => this.inTurn.zap(key));
  }

  async tx<T>(fn: (tx: Kv) => Promise<T>): Promise<T> {
    return this.enqueue(() => fn(this.inTurn));
  }
}
