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
import { KvImplWebTx } from './impl-kv-web-tx';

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

export class KvImplWeb implements Kv {
  private chain: Promise<void> = Promise.resolve();

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    assert.ok(
      typeof fn === 'function',
      'kv queue operation must be a function'
    );
    const run = this.chain.then(fn);
    this.chain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  get(key: Keyword): Promise<KvRecord | null> {
    return new Promise<KvRecord | null>((resolve) => {
      assertKvKey(key);
      resolve(
        this.enqueue(() => {
          const raw = requireLocalStorage().getItem(key);
          if (raw === null || raw.length === 0) {
            return Promise.resolve(null);
          }
          return Promise.resolve(
            parseKvRecordFromUnknown(hotAssert(), raw, 'kv web get')
          );
        })
      );
    });
  }

  put(key: Keyword, value: KvRecord): Promise<void> {
    return new Promise<void>((resolve) => {
      assertKvKey(key);
      assertKvRecord(hotAssert(), value, 'kv web put');
      resolve(
        this.enqueue(() => {
          requireLocalStorage().setItem(key, JSON.stringify(value));
          return Promise.resolve();
        })
      );
    });
  }

  zap(key: Keyword): Promise<void> {
    return new Promise<void>((resolve) => {
      assertKvKey(key);
      resolve(
        this.enqueue(() => {
          requireLocalStorage().removeItem(key);
          return Promise.resolve();
        })
      );
    });
  }

  tx<T>(fn: (tx: Kv) => Promise<T>): Promise<T> {
    return new Promise<T>((resolve) => {
      resolve(
        this.enqueue(async () => {
          return fn(new KvImplWebTx());
        })
      );
    });
  }
}
