// @io-wall-ok storage
import { hotAssert } from '@pkgs/assert-root-shared-ts/hot-asserts';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Keyword } from '@pkgs/keyword-shared-ts/keyword';
import { assertNamespacedKeyword } from '@pkgs/keyword-shared-ts/keyword';
import {
  assertKvRecord,
  parseKvRecordFromUnknown,
} from '@pkgs/kv-root-shared-ts/assert-kv-record';
import type { Kv, KvRecord } from '@pkgs/kv-root-shared-ts/interface';

function assertKvKey(key: string): asserts key is Keyword {
  assertNamespacedKeyword(hotAssert(), key);
}

function requireLocalStorage(): Storage {
  if (typeof globalThis.localStorage === 'undefined') {
    throw new Error(
      'localStorage is not available — Kv cannot be used on this platform'
    );
  }
  return globalThis.localStorage;
}

export class KvImplWebTx implements Kv {
  get(key: Keyword): Promise<KvRecord | null> {
    return new Promise<KvRecord | null>((resolve) => {
      assertKvKey(key);
      const raw = requireLocalStorage().getItem(key);
      if (raw === null || raw.length === 0) {
        resolve(null);
        return;
      }
      resolve(parseKvRecordFromUnknown(hotAssert(), raw, 'kv web tx get'));
    });
  }

  put(key: Keyword, value: KvRecord): Promise<void> {
    return new Promise<void>((resolve) => {
      assertKvKey(key);
      assertKvRecord(hotAssert(), value, 'kv web tx put');
      requireLocalStorage().setItem(key, JSON.stringify(value));

      resolve();
    });
  }

  zap(key: Keyword): Promise<void> {
    return new Promise<void>((resolve) => {
      assertKvKey(key);
      requireLocalStorage().removeItem(key);

      resolve();
    });
  }

  tx<T>(_fn: (tx: Kv) => Promise<T>): Promise<T> {
    return new Promise<T>(() => {
      assert.fail('KvImplWeb: nested transaction');
    });
  }
}
