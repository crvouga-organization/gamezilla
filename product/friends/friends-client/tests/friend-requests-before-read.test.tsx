import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { DeferredFriendRequests } from '@product/friends-client/deferred-friend-requests';
import { FriendRequestsEntry } from '@product/friends-client/friend-requests-entry';

import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { lateRowEngine, type Row } from './fake-sync-engine';

afterEach(cleanup);

const PHONE = { width: 390, height: 844 };
const BOB = '5a59aace-737d-4a8b-a4c4-b5ff90ca743e';
const REQUEST = {
  id: 'request-from-alice',
  from_user_id: '08ec5255-3ed5-4d8c-9ad9-bd183cb34448',
  to_user_id: BOB,
  status: 'pending',
  created_at: '2024-06-01T00:00:01.000Z',
  updated_at: '2024-06-01T00:00:01.000Z',
  responded_at: null,
};

function mountRequests(rows: readonly Row[], requests: () => JSX.Element) {
  const device = lateRowEngine(rows);
  const storage = new SecureStorageStore({
    getItem: async (key: string) =>
      key === LAST_LOCAL_ACCOUNT_ID_KEY ? BOB : null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  renderWithI18n(() => (
    <SecureStorageStoreProvider value={storage}>
      <SyncEngineProvider value={device.engine}>
        <TaskContext
          scope="content"
          viewport={PHONE}
          destination={{
            push: () => undefined,
            replace: () => undefined,
            back: () => undefined,
            canGoBack: () => false,
          }}
        >
          <TaskSession collection={PHONE}>{requests()}</TaskSession>
        </TaskContext>
      </SyncEngineProvider>
    </SecureStorageStoreProvider>
  ));
  return device;
}

async function openRequests(rows: readonly Row[]) {
  const device = mountRequests(rows, () => <FriendRequestsEntry />);
  await waitFor(() => expect(device.asked()).toBe(true));
  return () => {
    device.answer();
    flush();
  };
}

// regression: friend-requests-none-before-read
test('the row does not say that nobody asked before the requests are read', async () => {
  const answer = await openRequests([REQUEST]);
  expect(screen.getByText('Friend requests')).toBeVisible();
  expect(screen.queryByText('None')).toBeNull();
  answer();
  expect(
    await screen.findByRole('button', { name: /Friend requests/ })
  ).toHaveTextContent('1');
  expect(screen.queryByText('None')).toBeNull();
});

test('the row says None once the requests are read and nobody asked', async () => {
  const answer = await openRequests([]);
  answer();
  expect(await screen.findByText('None')).toBeVisible();
});

test('the row does not say that nobody asked while its code is on the way', async () => {
  const device = mountRequests([REQUEST], () => <DeferredFriendRequests />);
  expect(screen.getByText('Friend requests')).toBeVisible();
  expect(screen.queryByText('None')).toBeNull();
  await waitFor(() => expect(device.asked()).toBe(true));
  expect(screen.queryByText('None')).toBeNull();
});
