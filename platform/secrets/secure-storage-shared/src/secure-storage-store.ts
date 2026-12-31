import { assert } from '@platform/assert-shared/singleton';
import { assertSecureStorageKey, assertSecureStorageValue } from './contract';
import type { SecureStorage } from './interface';

type Listener = () => void;

export class SecureStorageStore {
  private readonly values = new Map<string, string | null>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly hydrated = new Set<string>();
  private readonly hydrating = new Map<string, Promise<string | null>>();
  private readonly epochs = new Map<string, number>();
  private readonly writing = new Map<string, Promise<void>>();
  private readonly following = new Map<string, symbol>();
  private epochClock = 0;

  constructor(readonly storage: SecureStorage) {
    storage.subscribe?.((key) => {
      this.follow(key);
    });
  }

  private follow(key: string): void {
    const reading = this.hydrating.get(key);
    if (!this.hydrated.has(key) && reading === undefined) return;
    const notice = Symbol(key);
    this.following.set(key, notice);
    void Promise.allSettled([reading, this.writing.get(key)])
      .then(() => this.storage.getItem(key))
      .then((value) => {
        if (this.following.get(key) === notice && value !== this.getValue(key))
          this.setValue(key, value);
      })
      .catch(() => undefined)
      .finally(() => {
        if (this.following.get(key) === notice) this.following.delete(key);
      });
  }

  getValue(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  peekValue(key: string): string | null {
    if (this.hydrated.has(key)) return this.values.get(key) ?? null;
    return this.values.get(key) ?? this.storage.peekItem?.(key) ?? null;
  }

  isHydrated(key: string): boolean {
    return this.hydrated.has(key);
  }

  getEpoch(key: string): number {
    return this.epochs.get(key) ?? 0;
  }

  subscribe(key: string, listener: Listener): () => void {
    let set = this.listeners.get(key);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  setValue(key: string, value: string | null): void {
    this.following.delete(key);
    this.publish(key, value);
  }

  private publish(key: string, value: string | null): void {
    this.stage(key, value);
    this.notify(key);
  }

  private stage(key: string, value: string | null): number {
    this.values.set(key, value);
    this.hydrated.add(key);
    const epoch = ++this.epochClock;
    assert.ok(
      Number.isSafeInteger(epoch) && epoch > (this.epochs.get(key) ?? 0),
      'Storage epochs must advance for each staged write'
    );
    this.epochs.set(key, epoch);
    return epoch;
  }

  private notify(key: string): void {
    const set = this.listeners.get(key);
    if (set !== undefined) for (const listener of set) listener();
  }

  async hydrate(key: string): Promise<string | null> {
    if (this.hydrated.has(key)) {
      return this.values.get(key) ?? null;
    }
    const inflight = this.hydrating.get(key);
    if (inflight !== undefined) {
      return inflight;
    }
    const promise = this.storage
      .getItem(key)
      .then((value) => {
        if (this.hydrated.has(key)) {
          return this.values.get(key) ?? null;
        }
        this.publish(key, value);
        return value;
      })
      .finally(() => {
        this.hydrating.delete(key);
      });
    this.hydrating.set(key, promise);
    return promise;
  }

  private clearRejected(key: string, cause: unknown): void {
    try {
      this.setValue(key, null);
    } catch (notification) {
      throw new AggregateError(
        [cause, notification],
        'Secure storage write and rollback notification failed',
        { cause }
      );
    }
  }

  async write(key: string, value: string | null): Promise<void> {
    assertSecureStorageKey(key);
    if (value !== null) assertSecureStorageValue(value);
    const previous = this.writing.get(key);
    const done = Promise.withResolvers<void>();
    this.writing.set(key, done.promise);
    this.following.delete(key);
    const epoch = this.stage(key, value);
    try {
      this.notify(key);
      if (previous) await previous;
      if (value === null) await this.storage.deleteItem(key);
      else await this.storage.setItem(key, value);
    } catch (error) {
      if (value !== null && this.getEpoch(key) === epoch)
        this.clearRejected(key, error);
      throw error;
    } finally {
      done.resolve(previous);
      void done.promise.then(() => {
        if (this.writing.get(key) === done.promise) this.writing.delete(key);
      });
    }
  }
}

export function createSecureStorageStore(
  storage: SecureStorage
): SecureStorageStore {
  return new SecureStorageStore(storage);
}

export async function writeSecureStorageItem(
  store: SecureStorageStore,
  key: string,
  value: string | null
): Promise<void> {
  await store.write(key, value);
}
