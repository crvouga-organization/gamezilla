import { expect, test } from 'bun:test';
import { createInMemorySecureStorage } from '../src/impl-memory';
import { createSecureStorageStore } from '../src/secure-storage-store';

test('storage validates keys and byte limits before publishing an optimistic value', async () => {
  const storage = createInMemorySecureStorage();
  const store = createSecureStorageStore(storage);
  const key = 'layout.v2-test_0';
  const exact = '😀'.repeat(512);
  await storage.setItem(key, exact);
  expect(store.peekValue(key)).toBe(exact);
  expect(store.isHydrated(key)).toBe(false);
  expect(await store.hydrate(key)).toBe(exact);
  const epoch = store.getEpoch(key);
  await expect(store.write(key, exact + 'a')).rejects.toThrow();
  expect(store.getEpoch(key)).toBe(epoch);
  expect(store.getValue(key)).toBe(exact);
  for (const bad of ['', 'space here', 'abc/def', 'ñ']) {
    await expect(store.write(bad, 'abc')).rejects.toThrow();
    await expect(storage.getItem(bad)).rejects.toThrow();
    await expect(storage.deleteItem(bad)).rejects.toThrow();
    expect(() => storage.peekItem?.(bad)).toThrow();
    expect(store.isHydrated(bad)).toBe(false);
  }
  await store.write(key, null);
  expect(store.peekValue(key)).toBeNull();
  expect(await storage.getItem(key)).toBeNull();
});

test('a delayed write cannot persist after a later removal, and other keys remain independent', async () => {
  const gate = Promise.withResolvers<undefined>();
  const storage = createInMemorySecureStorage();
  const store = createSecureStorageStore({
    ...storage,
    async setItem(key, value) {
      if (key === 'color') await gate.promise;
      await storage.setItem(key, value);
    },
  });
  const write = store.write('color', 'blue');
  const remove = store.write('color', null);
  expect(store.peekValue('color')).toBeNull();
  await store.write('theme', 'light');
  expect(await storage.getItem('theme')).toBe('light');
  gate.resolve(undefined);
  await Promise.all([write, remove]);
  expect(await storage.getItem('color')).toBeNull();
});

test('a rejected write is visible to its caller and cannot replace a newer value or strand the queue', async () => {
  const storage = createInMemorySecureStorage();
  const failure = new Error('storage unavailable');
  const store = createSecureStorageStore({
    ...storage,
    async setItem(key, value) {
      if (value === 'red') throw failure;
      await storage.setItem(key, value);
    },
  });
  await expect(store.write('color', 'red')).rejects.toBe(failure);
  expect(store.peekValue('color')).toBeNull();
  const first = store.write('color', 'red');
  const second = store.write('color', 'blue');
  await expect(first).rejects.toBe(failure);
  await second;
  expect(store.peekValue('color')).toBe('blue');
  expect(await storage.getItem('color')).toBe('blue');
});

test('a listener can replace a failed write without losing its newer value', async () => {
  const storage = createInMemorySecureStorage();
  const store = createSecureStorageStore({
    ...storage,
    async setItem(key, value) {
      if (value === 'red') throw new Error('red unavailable');
      await storage.setItem(key, value);
    },
  });
  let replacement: Promise<void> | undefined;
  store.subscribe('color', () => {
    if (store.peekValue('color') === 'red')
      replacement = store.write('color', 'blue');
  });
  await expect(store.write('color', 'red')).rejects.toThrow('red unavailable');
  await replacement;
  expect(store.peekValue('color')).toBe('blue');
  expect(await storage.getItem('color')).toBe('blue');
});

test('an observer rejection between a held write and removal cannot let the old value reappear on reopen', async () => {
  const storage = createInMemorySecureStorage();
  const gate = Promise.withResolvers<undefined>();
  const operations: (string | null)[] = [];
  const failure = new Error('observer unavailable');
  const store = createSecureStorageStore({
    ...storage,
    async setItem(key, value) {
      if (value === 'first') await gate.promise;
      if (key === 'color') operations.push(value);
      await storage.setItem(key, value);
    },
    async deleteItem(key) {
      operations.push(null);
      await storage.deleteItem(key);
    },
  });
  store.subscribe('color', () => {
    if (store.getValue('color') === 'rejected') throw failure;
  });
  const first = store.write('color', 'first');
  const rejected = store.write('color', 'rejected');
  const visibleAfterRejection = store.peekValue('color');
  const pending = Promise.allSettled([
    first,
    rejected,
    store.write('color', null),
  ]);
  await store.write('other', 'independent');
  expect(await storage.getItem('other')).toBe('independent');
  gate.resolve(undefined);
  expect(await pending).toEqual([
    { status: 'fulfilled', value: undefined },
    { status: 'rejected', reason: failure },
    { status: 'fulfilled', value: undefined },
  ]);
  expect(await createSecureStorageStore(storage).hydrate('color')).toBeNull();
  expect(visibleAfterRejection).toBeNull();
  expect(operations).toEqual(['first', null]);
  expect(store.peekValue('color')).toBeNull();
});

test('a failed optimistic notification leaves no uncommitted value and permits an explicit retry', async () => {
  const storage = createInMemorySecureStorage();
  const store = createSecureStorageStore(storage);
  const failure = new Error('observer unavailable');
  const stop = store.subscribe('color', () => {
    if (store.getValue('color') !== null) throw failure;
  });
  await expect(store.write('color', 'blue')).rejects.toBe(failure);
  expect(await storage.getItem('color')).toBeNull();
  expect(store.peekValue('color')).toBeNull();
  stop();
  await store.write('color', 'blue');
  expect(await createSecureStorageStore(storage).hydrate('color')).toBe('blue');
});

test('rollback notification failure retains the underlying persistence error and releases the queue', async () => {
  const storage = createInMemorySecureStorage();
  const failure = new Error('storage offline');
  const notification = new Error('cannot refresh display');
  const store = createSecureStorageStore({
    ...storage,
    async setItem(key, value) {
      if (value === 'offline') throw failure;
      await storage.setItem(key, value);
    },
  });
  store.subscribe('color', () => {
    if (store.getValue('color') === null) throw notification;
  });
  await expect(store.write('color', 'offline')).rejects.toMatchObject({
    cause: failure,
    errors: [failure, notification],
  });
  expect(store.peekValue('color')).toBeNull();
  await store.write('color', 'retry');
  expect(await storage.getItem('color')).toBe('retry');
});
