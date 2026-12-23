// @io-wall-ok timers
import { describe, expect, test } from 'bun:test';
import type { SecureStorage } from '@pkgs/secure-storage-root-shared-ts/interface';
import {
  createSecureStorageStore,
  writeSecureStorageItem,
} from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { wrapSecureStorage } from '../src/contract';

class InMemorySecureStorage implements SecureStorage {
  private readonly map = new Map<string, string>();

  getItem(key: string): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      resolve(this.map.get(key) ?? null);
    });
  }

  setItem(key: string, value: string): Promise<void> {
    return new Promise<void>((resolve) => {
      this.map.set(key, value);

      resolve();
    });
  }

  deleteItem(key: string): Promise<void> {
    return new Promise<void>((resolve) => {
      this.map.delete(key);

      resolve();
    });
  }

  has(key: string): boolean {
    return this.map.has(key);
  }
}

function openTabsOn(
  shared: InMemorySecureStorage
): () => ReturnType<typeof createSecureStorageStore> {
  const tabs = new Set<(key: string) => void>();
  return () => {
    let mine: ((key: string) => void) | undefined;
    const tell = (key: string) => {
      for (const other of tabs) if (other !== mine) other(key);
    };
    return createSecureStorageStore({
      getItem: (key) => shared.getItem(key),
      setItem: async (key, value) => {
        await shared.setItem(key, value);
        tell(key);
      },
      deleteItem: async (key) => {
        await shared.deleteItem(key);
        tell(key);
      },
      subscribe(listener) {
        mine = listener;
        tabs.add(listener);
        return () => tabs.delete(listener);
      },
    });
  };
}

describe('SecureStorageStore', () => {
  test('getValue returns null for unhydrated key', () => {
    const store = createSecureStorageStore(new InMemorySecureStorage());
    expect(store.getValue('missing')).toBeNull();
  });

  test('setValue makes value visible synchronously', () => {
    const store = createSecureStorageStore(new InMemorySecureStorage());
    store.setValue('k', 'v');
    expect(store.getValue('k')).toBe('v');
    expect(store.isHydrated('k')).toBe(true);
  });

  test('setValue with null marks the key as absent', () => {
    const store = createSecureStorageStore(new InMemorySecureStorage());
    store.setValue('k', null);
    expect(store.getValue('k')).toBeNull();
    expect(store.isHydrated('k')).toBe(true);
  });

  test('stores are isolated — no shared module state', () => {
    const a = createSecureStorageStore(new InMemorySecureStorage());
    const b = createSecureStorageStore(new InMemorySecureStorage());
    a.setValue('k', '1');
    expect(b.getValue('k')).toBeNull();
  });
});

describe('SecureStorageStore writes', () => {
  test('write writes through to storage and updates store', async () => {
    const storage = new InMemorySecureStorage();
    const store = createSecureStorageStore(storage);
    await writeSecureStorageItem(store, 'token', 'abc');

    expect(store.getValue('token')).toBe('abc');
    expect(await storage.getItem('token')).toBe('abc');
  });

  test('write with null deletes from storage and clears store', async () => {
    const storage = new InMemorySecureStorage();
    const store = createSecureStorageStore(storage);
    await writeSecureStorageItem(store, 'token', 'abc');
    await writeSecureStorageItem(store, 'token', null);

    expect(store.getValue('token')).toBeNull();
    expect(storage.has('token')).toBe(false);
  });

  test('write updates store before slow storage I/O resolves', async () => {
    let resolveDelete: (() => void) | undefined;
    const storage: SecureStorage = {
      getItem: () => Promise.resolve(null),
      setItem: () => Promise.resolve(undefined),
      deleteItem: () =>
        new Promise<void>((resolve) => {
          resolve(
            new Promise<void>((resolve) => {
              resolveDelete = resolve;
            })
          );
        }),
    };
    const store = createSecureStorageStore(storage);

    store.setValue('token', 'stale');
    const writePromise = writeSecureStorageItem(store, 'token', null);
    expect(store.getValue('token')).toBeNull();
    resolveDelete?.();
    await writePromise;
  });
});

describe('SecureStorageStore hydration', () => {
  test('setValue during in-flight hydrate is not overwritten by a late null read', async () => {
    let resolveGet: ((value: string | null) => void) | undefined;
    const storage: SecureStorage = {
      getItem: () =>
        new Promise((resolve) => {
          resolveGet = resolve;
        }),
      setItem: () => Promise.resolve(undefined),
      deleteItem: () => Promise.resolve(undefined),
    };
    const store = createSecureStorageStore(storage);

    const hydratePromise = store.hydrate('signInPending');
    store.setValue('signInPending', '{"startedAt":"x"}');
    resolveGet?.(null);
    await hydratePromise;

    expect(store.getValue('signInPending')).toBe('{"startedAt":"x"}');
  });

  // regression: stale-tab-acts-as-guest-after-sign-in
  test('a tab takes the session another tab saved', async () => {
    const shared = new InMemorySecureStorage();
    const openTab = openTabsOn(shared);
    const signingIn = openTab();
    const alreadyOpen = openTab();
    await alreadyOpen.hydrate('sessionToken');
    let told = 0;
    alreadyOpen.subscribe('sessionToken', () => {
      told += 1;
    });

    await writeSecureStorageItem(signingIn, 'sessionToken', 'account-session');
    await Bun.sleep(0);
    expect(alreadyOpen.getValue('sessionToken')).toBe('account-session');
    expect(told).toBe(1);

    await writeSecureStorageItem(signingIn, 'sessionToken', null);
    await Bun.sleep(0);
    expect(alreadyOpen.getValue('sessionToken')).toBeNull();

    await writeSecureStorageItem(signingIn, 'deviceId', 'device-1');
    await Bun.sleep(0);
    expect(alreadyOpen.isHydrated('deviceId')).toBe(false);
    expect(await alreadyOpen.hydrate('deviceId')).toBe('device-1');
  });
});

function observable() {
  const calls: PromiseWithResolvers<string | null>[] = [];
  const started = Array.from({ length: 4 }, () =>
    Promise.withResolvers<undefined>()
  );
  const listeners = new Set<(key: string) => void>();
  const storage = wrapSecureStorage({
    getItem() {
      const next = Promise.withResolvers<string | null>();
      started[calls.length]?.resolve(undefined);
      calls.push(next);
      return next.promise;
    },
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  const store = createSecureStorageStore(storage);
  return {
    store,
    calls,
    changed: async (index: number) => {
      for (const listener of listeners) listener('color');
      await started[index]?.promise;
    },
  };
}

test('later cross-tab notifications win even when reads finish in reverse order', async () => {
  const { store, calls, changed } = observable();
  store.setValue('color', 'initial');
  const events: string[] = [];
  const fresh = Promise.withResolvers<undefined>();
  const stop = store.subscribe('color', () => {
    events.push(store.getValue('color') ?? 'removed');
    fresh.resolve(undefined);
  });
  await changed(0);
  await changed(1);
  calls[1]?.resolve('new');
  await fresh.promise;
  calls[0]?.resolve('old');
  await Bun.sleep(0);
  expect(events).toEqual(['new']);
  stop();
  await changed(2);
  await store.write('color', null);
  calls[2]?.resolve('stale');
  await Bun.sleep(0);
  expect(store.peekValue('color')).toBeNull();
  expect(events).toEqual(['new']);
});

test('concurrent hydration shares a single read, retries after failure and skips hydrated keys', async () => {
  const { store, calls } = observable();
  const first = store.hydrate('color');
  const second = store.hydrate('color');
  expect(calls).toHaveLength(1);
  calls[0]?.reject(new Error('retry'));
  expect(
    (await Promise.allSettled([first, second])).map((r) => r.status)
  ).toEqual(['rejected', 'rejected']);
  expect(store.isHydrated('color')).toBe(false);
  const retry = store.hydrate('color');
  calls[1]?.resolve('blue');
  expect(await retry).toBe('blue');
  expect(await store.hydrate('color')).toBe('blue');
  expect(calls).toHaveLength(2);
});

test('a change during initial hydration causes a new read after hydration settles', async () => {
  const { store, calls, changed } = observable();
  const original = store.hydrate('color');
  const next = changed(1);
  calls[0]?.resolve('old');
  expect(await original).toBe('old');
  await next;
  const seen = Promise.withResolvers<undefined>();
  store.subscribe('color', () => seen.resolve(undefined));
  calls[1]?.resolve('blue');
  await seen.promise;
  expect(store.getValue('color')).toBe('blue');
});

test('a failed refresh keeps the current value and later notifications recover without duplicate events', async () => {
  const { store, calls, changed } = observable();
  store.setValue('color', 'blue');
  const original = store.getEpoch('color');
  const seen: (string | null)[] = [];
  store.subscribe('color', () => {
    seen.push(store.getValue('color'));
  });
  await changed(0);
  calls[0]?.reject(new Error('temporary read failure'));
  await Bun.sleep(0);
  expect(store.getValue('color')).toBe('blue');
  await changed(1);
  calls[1]?.resolve('blue');
  await Bun.sleep(0);
  expect(store.getEpoch('color')).toBe(original);
  expect(seen).toEqual([]);
  await changed(2);
  calls[2]?.resolve('green');
  await Bun.sleep(0);
  expect(seen).toEqual(['green']);
  expect(store.getEpoch('color')).toBeGreaterThan(original);
});
