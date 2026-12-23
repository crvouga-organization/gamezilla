import { hotAssert } from '@pkgs/assert-root-shared-ts/hot-asserts';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Keyword } from '@pkgs/keyword-shared-ts/keyword';
import { assertNamespacedKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { assertKvRecord } from './assert-kv-record';
import type { Kv, KvRecord } from './interface';

function assertKvKey(key: string): asserts key is Keyword {
  assertNamespacedKeyword(hotAssert(), key);
}

export class KvImplInMemoryTx implements Kv {
  constructor(private readonly map: Map<Keyword, KvRecord>) {}

  get(key: Keyword): Promise<KvRecord | null> {
    return new Promise<KvRecord | null>((resolve) => {
      assertKvKey(key);
      const v = this.map.get(key);
      resolve(v !== undefined ? structuredClone(v) : null);
    });
  }

  put(key: Keyword, value: KvRecord): Promise<void> {
    return new Promise<void>((resolve) => {
      assertKvKey(key);
      assertKvRecord(hotAssert(), value, 'kv in-memory tx put');
      this.map.set(key, structuredClone(value));

      resolve();
    });
  }

  zap(key: Keyword): Promise<void> {
    return new Promise<void>((resolve) => {
      assertKvKey(key);
      this.map.delete(key);

      resolve();
    });
  }

  tx<T>(_fn: (tx: Kv) => Promise<T>): Promise<T> {
    return new Promise<T>(() => {
      assert.fail('KvImplInMemory: nested transaction');
    });
  }
}
