import { hotAssert } from '@platform/assert-shared/hot-asserts';
import { assert } from '@platform/assert-shared/singleton';
import {
  persistItem,
  type StorageArea,
} from '@platform/browser-shared/storage-area';
import type { Keyword } from '@platform/keyword-shared/keyword';
import { assertNamespacedKeyword } from '@platform/keyword-shared/keyword';
import {
  assertKvRecord,
  parseKvRecordFromUnknown,
} from '@platform/kv-shared/assert-kv-record';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';

export function assertKvKey(key: string): asserts key is Keyword {
  assertNamespacedKeyword(hotAssert(), key);
}

export class StorageAreaTx implements Kv {
  constructor(
    private readonly prefix: string,
    private readonly area: StorageArea
  ) {}

  async get(key: Keyword): Promise<KvRecord | null> {
    assertKvKey(key);
    return this.peek(key);
  }

  peek(key: Keyword): KvRecord | null {
    assertKvKey(key);
    const raw = this.area.get(this.prefix + key);
    if (raw === null || raw.length === 0) return null;
    return parseKvRecordFromUnknown(hotAssert(), raw, 'kv web get');
  }

  async put(key: Keyword, value: KvRecord): Promise<void> {
    assertKvKey(key);
    assertKvRecord(hotAssert(), value, 'kv web put');
    persistItem(this.area, this.prefix + key, JSON.stringify(value));
  }

  async zap(key: Keyword): Promise<void> {
    assertKvKey(key);
    this.area.remove(this.prefix + key);
  }

  async tx<T>(_fn: (tx: Kv) => Promise<T>): Promise<T> {
    assert.fail('KvImplWeb: nested transaction');
  }
}
