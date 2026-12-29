import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { storedText } from '@product/moderation-shared/user-written';
import { useKnownUserProfiles } from '@product/user-search-client/use-known-user-profiles';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { syncEngineDouble, watchRows } from './sync-engine-double';

afterEach(cleanup);

const ME = '5a59aace-737d-4a8b-a4c4-b5ff90ca743e';
const ALICE = {
  id: '08ec5255-3ed5-4d8c-9ad9-bd183cb34448',
  username: 'alice',
  avatar_config: null,
};

test('known people report loading until the local profile read answers', () => {
  let hydrated = false;
  const listeners = new Set<() => void>();
  const engine = syncEngineDouble({
    watch: watchRows(() => ({
      rows: () => (hydrated ? [ALICE] : []),
      hydrated: () => hydrated,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    })),
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
  });
  const storage = new SecureStorageStore({
    getItem: async (key: string) =>
      key === LAST_LOCAL_ACCOUNT_ID_KEY ? ME : null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  let read: ReturnType<typeof useKnownUserProfiles> | undefined;
  const Probe = () => {
    read = useKnownUserProfiles(() => '');
    return null;
  };
  renderWithI18n(() => (
    <SecureStorageStoreProvider value={storage}>
      <ModerationProvider rules={shippedModerationRules()}>
        <SyncEngineProvider value={engine}>
          <Probe />
        </SyncEngineProvider>
      </ModerationProvider>
    </SecureStorageStoreProvider>
  ));
  expect(read?.isLoading()).toBe(true);
  expect(read?.profiles()).toEqual([]);
  hydrated = true;
  for (const listener of listeners) listener();
  flush();
  expect(read?.isLoading()).toBe(false);
  expect(
    read?.profiles().map((profile) => storedText(profile.username))
  ).toEqual(['alice']);
});
