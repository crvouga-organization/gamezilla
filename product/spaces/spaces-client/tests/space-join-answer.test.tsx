import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { IdProvider } from '@platform/uuid-client/solid';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { useSpacePresence } from '@product/spaces-client/public-use-space-presence';
import { cleanup, render } from '@solidjs/testing-library';
import { createEffect } from 'solid-js';
import {
  DEVICE,
  GUEST,
  HOST,
  HOST_ACCOUNT,
  openGuestDevice,
  type ReadOrder,
  SPACE,
} from './guest-device-reads';

afterEach(cleanup);

async function storageOf(person: string) {
  const store = new SecureStorageStore({
    getItem: (key) => {
      if (key === LAST_LOCAL_ACCOUNT_ID_KEY) return Promise.resolve(person);
      return Promise.resolve(key === DEVICE_ID_KEY ? DEVICE : null);
    },
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  await store.hydrate(DEVICE_ID_KEY);
  return store;
}

async function openSpaceLink(person: string, order?: ReadOrder) {
  const device = await openGuestDevice(order);
  const store = await storageOf(person);
  const shown: string[] = [];
  function Page() {
    const presence = useSpacePresence(SPACE);
    createEffect(
      () => presence().status,
      (status) => {
        if (shown.at(-1) !== status) shown.push(status);
      }
    );
    return null;
  }
  render(() => (
    <ClockProvider clock={device.clock} timers={device.timers}>
      <IdProvider createId={() => DEVICE} random={() => 0.5}>
        <SecureStorageStoreProvider value={store}>
          <SyncEngineProvider value={device.engine}>
            <Page />
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </IdProvider>
    </ClockProvider>
  ));
  await device.answerReads();
  return { device, shown };
}

const ORDERS: readonly ReadOrder[] = ['oldest first', 'newest first'];

for (const order of ORDERS) {
  // regression: joining-flashes-not-confirmed
  test(`a guest goes from the invitation into the space once, with the join answered (reads answered ${order})`, async () => {
    const { device, shown } = await openSpaceLink(GUEST, order);
    expect(shown).toEqual(['loading', 'join']);
    await device.sendsJoin(GUEST);
    await device.answerReads();
    expect(shown).toEqual(['loading', 'join']);
    await device.joinIsAnswered();
    await device.answerReads();
    expect(shown).toEqual(['loading', 'join', 'active']);
  });
}

test('a refused join never shows the space, not even while its seat is still stored', async () => {
  const { device, shown } = await openSpaceLink(GUEST);
  await device.sendsJoin(GUEST);
  await device.answerReads();
  await device.joinIsRefused();
  await device.answerReads();
  await device.refusedSeatIsUndone();
  await device.answerReads();
  expect(shown).toEqual(['loading', 'join']);
});

test('a guest whose join is no longer remembered on the device is in the space', async () => {
  const { device, shown } = await openSpaceLink(GUEST);
  await device.holdsSeat(GUEST);
  await device.answerReads();
  expect(shown).toEqual(['loading', 'join', 'active']);
});

test('a host does not wait for an answer to be in their own space', async () => {
  for (const host of [HOST, HOST_ACCOUNT]) {
    const { device, shown } = await openSpaceLink(host);
    expect(shown.at(-1)).not.toBe('active');
    await device.sendsJoin(host);
    await device.answerReads();
    expect(shown.at(-1)).toBe('active');
    cleanup();
  }
});
