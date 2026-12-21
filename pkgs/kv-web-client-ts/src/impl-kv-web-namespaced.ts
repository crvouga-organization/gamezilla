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
import { KvImplWebNamespacedTx } from './impl-kv-web-namespaced-tx';

function assertKvKey(key: string): asserts key is Keyword {
  assertNamespacedKeyword(hotAssert(), key);
}

function requireLocalStorage(): Storage {
  if (typeof globalThis.localStorage === 'undefined') {
    throw new Error(
      'localStorage is not available — namespaced Kv cannot be used on this platform'
    );
  }
  return globalThis.localStorage;
}

export class KvImplWebNamespaced implements Kv {
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly namespace: string) {}

  private physicalKey(key: Keyword): string {
    return `${this.namespace}.${key}`;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    assert.ok(
      typeof fn === 'function',
      'namespaced kv queue operation must be a function'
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
        this.enqueue(async () => {
          const raw = requireLocalStorage().getItem(this.physicalKey(key));
          if (raw === null || raw.length === 0) {
            return null;
          }
          return parseKvRecordFromUnknown(hotAssert(), raw, 'kv web ns get');
        })
      );
    });
  }

  put(key: Keyword, value: KvRecord): Promise<void> {
    return new Promise<void>((resolve) => {
      assertKvKey(key);
      assertKvRecord(hotAssert(), value, 'kv web ns put');
      resolve(
        this.enqueue(async () => {
          requireLocalStorage().setItem(
            this.physicalKey(key),
            JSON.stringify(value)
          );
        })
      );
    });
  }

  zap(key: Keyword): Promise<void> {
    return new Promise<void>((resolve) => {
      assertKvKey(key);
      resolve(
        this.enqueue(async () => {
          requireLocalStorage().removeItem(this.physicalKey(key));
        })
      );
    });
  }

  tx<T>(fn: (tx: Kv) => Promise<T>): Promise<T> {
    return new Promise<T>((resolve) => {
      resolve(
        this.enqueue(async () => {
          return fn(new KvImplWebNamespacedTx(this.namespace));
        })
      );
    });
  }
}

export function clearNamespacedKvWeb(namespace: string): void {
  const storage = globalThis.localStorage;
  if (storage === undefined) return;
  const prefix = `${namespace}.`;
  const toRemove: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== null && key.startsWith(prefix)) {
      toRemove.push(key);
    }
  }
  for (const key of toRemove) {
    storage.removeItem(key);
  }
}

export function dumpNamespacedKvWeb(namespace: string): Record<string, string> {
  const storage = globalThis.localStorage;
  if (storage === undefined) return {};
  const prefix = `${namespace}.`;
  const out: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === null || !key.startsWith(prefix)) continue;
    const value = storage.getItem(key);
    if (value !== null) out[key.slice(prefix.length)] = value;
  }
  return out;
}
