import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { DeferredFriendsCount } from '@product/friends-client/deferred-friends-count';
import { ProfileFriendsCount } from '@product/friends-client/profile-friends-stats-view';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { lateRowEngine } from './fake-sync-engine';

afterEach(cleanup);

const BOB = '5a59aace-737d-4a8b-a4c4-b5ff90ca743e';
const ALICE_FRIENDSHIP = {
  friend_id: '08ec5255-3ed5-4d8c-9ad9-bd183cb34448',
  username: 'alice',
  avatar_config: null,
  friends_since: '2024-06-01T00:00:01.000Z',
};

function slowFriendsRead() {
  const device = lateRowEngine([ALICE_FRIENDSHIP]);
  const storage = new SecureStorageStore({
    getItem: async (key: string) =>
      key === LAST_LOCAL_ACCOUNT_ID_KEY ? BOB : null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  const { container } = renderWithI18n(() => (
    <SecureStorageStoreProvider value={storage}>
      <SyncEngineProvider value={device.engine}>
        <TaskSession
          scope="content"
          destination={{
            push: () => undefined,
            replace: () => undefined,
            back: () => undefined,
            canGoBack: () => false,
          }}
        >
          <ProfileFriendsCount />
        </TaskSession>
      </SyncEngineProvider>
    </SecureStorageStoreProvider>
  ));
  return {
    container,
    asked: device.asked,
    answer: () => {
      device.answer();
      flush();
    },
  };
}

test('the friend count waits for the friends read instead of saying 0', async () => {
  // regression: profile-friend-count-zero-while-loading
  const device = slowFriendsRead();
  await waitFor(() => expect(device.asked()).toBe(true));
  expect(screen.queryByTestId(Handles.profileFriendsCount)).toBeNull();
  device.answer();
  await waitFor(() =>
    expect(screen.getByTestId(Handles.profileFriendsCount).textContent).toBe(
      '1'
    )
  );
});

test('the count keeps one height while its code and its friends are on the way', async () => {
  // regression: profile-friend-count-placeholder-shifts-layout
  const downloading = renderWithI18n(() => <DeferredFriendsCount />);
  const whileDownloading = downloading.container.innerHTML;
  cleanup();
  const device = slowFriendsRead();
  await waitFor(() => expect(device.asked()).toBe(true));
  expect(whileDownloading).toContain('–');
  expect(device.container.innerHTML).toBe(whileDownloading);
});
