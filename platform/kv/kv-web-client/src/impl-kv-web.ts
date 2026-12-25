import { hotAssert } from '@pkgs/assert-root-shared-ts/hot-asserts';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { deviceStorageArea } from '@pkgs/browser-client-ts/web-storage-area';
import type { StorageArea } from '@pkgs/browser-root-shared-ts/storage-area';
import type { Keyword } from '@pkgs/keyword-shared-ts/keyword';
import { assertKvRecord } from '@pkgs/kv-root-shared-ts/assert-kv-record';
import type { Kv, KvRecord } from '@pkgs/kv-root-shared-ts/interface';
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
