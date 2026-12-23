import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  DurableObjectKvStorage,
  DurableObjectKvTransaction,
} from '@pkgs/room-adapter-durable-object-shared-ts/types';

const KV_MULTI_KEY_LIMIT = 128;

export type KvFault =
  | { readonly kind: 'fail-before-commit' }
  | { readonly kind: 'fail-after-commit' };

const EMPTY_ENTRIES: readonly (readonly [string, unknown])[] = [];

export class TransactionalKv implements DurableObjectKvStorage {
  values = new Map(EMPTY_ENTRIES);
  private pending: KvFault | null = null;
  committedTransactions = 0;
  rolledBackTransactions = 0;
  listCalls: { readonly limit: number | undefined }[] = [];

  armFault(fault: KvFault): void {
    assert.oneOf(
      fault.kind,
      ['fail-before-commit', 'fail-after-commit'] as const,
      'kv fault kind must be valid'
    );
    this.pending = fault;
  }

  async get<T>(key: string): Promise<T | undefined>;
  get(key: string): Promise<unknown> {
    return new Promise<unknown>((resolve) => {
      resolve(structuredClone(this.values.get(key)));
    });
  }

  async put(key: string, value: unknown): Promise<void>;
  async put(entries: Record<string, unknown>): Promise<void>;
  put(key: string | Record<string, unknown>, value?: unknown): Promise<void> {
    return new Promise<void>((resolve) => {
      const entries = typeof key === 'string' ? { [key]: value } : key;
      if (Object.keys(entries).length > KV_MULTI_KEY_LIMIT)
        throw new Error('put exceeds the 128 key limit');
      for (const [name, item] of Object.entries(entries))
        this.values.set(name, structuredClone(item));

      resolve();
    });
  }

  delete(key: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      resolve(this.values.delete(key));
    });
  }

  async list<T>(options?: {
    prefix?: string;
    startAfter?: string;
    reverse?: boolean;
    limit?: number;
  }): Promise<Map<string, T>>;
  list(options?: {
    prefix?: string;
    startAfter?: string;
    reverse?: boolean;
    limit?: number;
  }): Promise<Map<string, unknown>> {
    return new Promise<Map<string, unknown>>((resolve) => {
      this.listCalls.push({ limit: options?.limit });
      const ordered = [...this.values]
        .filter(
          ([key]) =>
            (options?.prefix === undefined || key.startsWith(options.prefix)) &&
            (options?.startAfter === undefined || key > options.startAfter)
        )
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]): [string, unknown] => [key, structuredClone(item)]);
      if (options?.reverse === true) ordered.reverse();
      resolve(
        new Map(
          options?.limit === undefined
            ? ordered
            : ordered.slice(0, options.limit)
        )
      );
    });
  }

  async transaction<T>(
    body: (tx: DurableObjectKvTransaction) => Promise<T>
  ): Promise<T> {
    assert.ok(
      typeof body === 'function',
      'kv transaction requires body function'
    );
    const saved = new Map(this.values);
    const fault = this.pending;
    this.pending = null;
    let result: T;
    try {
      result = await body(this);
      if (fault?.kind === 'fail-before-commit')
        throw new Error('storage failed before the transaction committed');
    } catch (error) {
      this.values = saved;
      this.rolledBackTransactions += 1;
      throw error;
    }
    this.committedTransactions += 1;
    if (fault?.kind === 'fail-after-commit')
      throw new Error('storage reply lost after the transaction committed');
    return result;
  }
}
