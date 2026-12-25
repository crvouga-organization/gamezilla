import { expect, test } from 'bun:test';
import { readUtf8, writeUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { lazyObjectStore } from '@product/app-root-server/lazy-object-store';

function countingLoader(store: ObjectStore) {
  const calls = { count: 0 };
  return {
    calls,
    load: async () => {
      calls.count += 1;
      return store;
    },
  };
}

// regression: cold-api-opening-loads-unused-storage-client
test('an object store is not built until something is stored or read', async () => {
  const inner = new ObjectStoreImplInMemory();
  const { calls, load } = countingLoader(inner);
  const store = lazyObjectStore(load);
  const scoped = store.withPrefix('bug-reports');
  expect(calls.count).toBe(0);

  await writeUtf8(scoped, 'one.txt', 'hello');
  expect(calls.count).toBe(1);
  expect(await readUtf8(inner, 'bug-reports/one.txt')).toBe('hello');
  expect(await readUtf8(store, 'bug-reports/one.txt')).toBe('hello');
  expect(await store.head('bug-reports/one.txt')).toBe(true);
  expect(await store.listKeys()).toEqual(['bug-reports/one.txt']);
  await store.deleteMany(['bug-reports/one.txt']);
  expect(await scoped.head('one.txt')).toBe(false);
  expect(calls.count).toBe(1);
});

test('a store that fails to build is tried again on the next use', async () => {
  const inner = new ObjectStoreImplInMemory();
  let attempts = 0;
  const store = lazyObjectStore(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('storage unavailable');
    return inner;
  });
  await expect(store.head('a')).rejects.toThrow('storage unavailable');
  await writeUtf8(store, 'a', 'kept');
  expect(await readUtf8(inner, 'a')).toBe('kept');
  expect(attempts).toBe(2);
});
