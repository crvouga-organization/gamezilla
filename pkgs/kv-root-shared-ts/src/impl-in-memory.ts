import { hotAssert } from '@pkgs/assert-root-shared-ts/hot-asserts';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Keyword } from '@pkgs/keyword-shared-ts/keyword';
import { assertNamespacedKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { assertKvRecord } from './assert-kv-record';
import { KvImplInMemoryTx } from './impl-in-memory-tx';
import type { Kv, KvRecord } from './interface';

export type KvImplInMemoryOptions = {
  readonly onFault?: () => Error | null | undefined;
};

export class KvImplInMemory implements Kv {
  private readonly map = new Map<Keyword, KvRecord>();
  private chain: Promise<void> = Promise.resolve();
  private fault: (() => Error | null | undefined) | null;
  private armedFault: Error | null = null;

  constructor(options?: KvImplInMemoryOptions) {
    assert.ok(
      options?.onFault === undefined || typeof options.onFault === 'function',
      'KvImplInMemory: onFault must be a function when provided'
    );
    this.fault = options?.onFault ?? null;
  }

  armFault(error: Error): void {
    assert.instanceOf(
      error,
      Error,
      'KvImplInMemory: armed fault must be an Error'
    );
    this.armedFault = error;
  }

  clearForTest(): void {
    this.map.clear();
  }

  private maybeThrow(): void {
    if (this.armedFault !== null) {
      const err = this.armedFault;
      this.armedFault = null;
      assert.instanceOf(
        err,
        Error,
        'KvImplInMemory: armed fault must be an Error'
      );
      throw err;
    }
    if (this.fault !== null) {
      const err = this.fault();
      if (err != null) throw err;
    }
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    assert.ok(
      typeof fn === 'function',
      'KvImplInMemory: enqueued task must be a function'
    );
    const run = this.chain.then(async () => {
      this.maybeThrow();
      return fn();
    });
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
          const v = this.map.get(key);
          return Promise.resolve(v !== undefined ? structuredClone(v) : null);
        })
      );
    });
  }

  put(key: Keyword, value: KvRecord): Promise<void> {
    return new Promise<void>((resolve) => {
      assertKvKey(key);
      assertKvRecord(hotAssert(), value, 'kv in-memory put');
      resolve(
        this.enqueue(() => {
          this.map.set(key, structuredClone(value));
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
          this.map.delete(key);
          return Promise.resolve();
        })
      );
    });
  }

  tx<T>(fn: (tx: Kv) => Promise<T>): Promise<T> {
    return new Promise<T>((resolve) => {
      resolve(
        this.enqueue(async () => {
          const tx = new KvImplInMemoryTx(this.map);
          return fn(tx);
        })
      );
    });
  }
}

function assertKvKey(key: string): asserts key is Keyword {
  assertNamespacedKeyword(hotAssert(), key);
}
