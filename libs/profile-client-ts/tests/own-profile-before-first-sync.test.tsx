import { afterEach, expect, test } from 'bun:test';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { useOwnProfile } from '@libs/profile-client-ts/use-own-profile';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { profileRowSyncEngine } from './profile-row-sync-engine';

afterEach(cleanup);

const PERSON = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';

function engineThatNeverReachedTheServer() {
  return {
    ...profileRowSyncEngine({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
      onWatch: () => undefined,
    }),
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, lastError: 'offline' }),
      subscribe: () => () => undefined,
    },
  };
}

function Probe() {
  const profile = useOwnProfile();
  return <Observation testId="status">{profile.status()}</Observation>;
}

// regression: own-profile-fails-before-its-local-row
test('a known person with no profile row yet is not told their profile failed', () => {
  const store = new SecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, PERSON);
  render(() => (
    <SecureStorageStoreProvider value={store}>
      <ModerationProvider rules={shippedModerationRules()}>
        <SyncEngineProvider value={engineThatNeverReachedTheServer()}>
          <Probe />
        </SyncEngineProvider>
      </ModerationProvider>
    </SecureStorageStoreProvider>
  ));
  flush();
  expect(screen.getByTestId('status').textContent).toBe('ready');
});
