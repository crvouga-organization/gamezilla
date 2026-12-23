import { expect, test } from 'bun:test';
import { createInMemoryPage } from '@pkgs/browser-root-shared-ts/in-memory-page-lifecycle';
import { createInMemoryStorageArea } from '@pkgs/browser-root-shared-ts/in-memory-storage-area';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { createNamespacedWebSecureStorage } from '@pkgs/secure-storage-web-client-ts/impl-web';

const TOKEN = 'token';

function openPage(kept: Readonly<Record<string, string>> = {}) {
  const deviceArea = createInMemoryStorageArea(kept);
  const life = createInMemoryPage();
  const storage = createNamespacedWebSecureStorage('app', {
    deviceArea,
    tabArea: createInMemoryStorageArea(),
    page: life.page,
  });
  return { deviceArea, life, store: createSecureStorageStore(storage) };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

test('a page that heard nothing while it was away notices on its return that somebody signed out', async () => {
  const { deviceArea, life, store } = openPage({ 'app.token': 'anna' });
  expect(await store.hydrate(TOKEN)).toBe('anna');
  life.leave(true);
  deviceArea.remove('app.token');
  life.comeBack(true);
  await settle();
  expect(store.getValue(TOKEN)).toBeNull();
});

test('a page that returns to the same person tells nobody of a change', async () => {
  const { life, store } = openPage({ 'app.token': 'anna' });
  await store.hydrate(TOKEN);
  const heard: string[] = [];
  store.subscribe(TOKEN, () => heard.push(TOKEN));
  life.leave(true);
  life.comeBack(true);
  await settle();
  expect(heard).toEqual([]);
});

test('a page hears what other tabs change until it stops listening', () => {
  const { deviceArea, life } = openPage();
  const heard: string[] = [];
  const storage = createNamespacedWebSecureStorage('app', {
    deviceArea,
    tabArea: createInMemoryStorageArea(),
    page: life.page,
  });
  void storage.getItem(TOKEN);
  const stop = storage.subscribe?.((key) => heard.push(key));
  deviceArea.changeElsewhere('app.token', 'anna');
  deviceArea.changeElsewhere('other.token', 'ben');
  life.comeBack(true);
  stop?.();
  deviceArea.changeElsewhere('app.token', null);
  life.comeBack(true);
  expect(heard).toEqual([TOKEN, TOKEN]);
});

test('a page without storage starts signed out and says so when signing in fails to be kept', async () => {
  const { deviceArea, store } = openPage({ 'app.token': 'anna' });
  deviceArea.refuse();
  expect(store.peekValue(TOKEN)).toBeNull();
  await expect(store.write(TOKEN, 'anna')).rejects.toThrow('not available');
  expect(store.getValue(TOKEN)).toBeNull();
});
