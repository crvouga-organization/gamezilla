import { afterEach, expect, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import {
  markWritten,
  storedText,
} from '@libs/moderation-shared-ts/user-written';
import { ProfileProvider } from '@libs/profile-client-ts/profile-provider';
import { useOwnProfile } from '@libs/profile-client-ts/use-own-profile';
import type { ProfileRow } from '@libs/profile-shared-ts/profile-row-sql';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import {
  createSecureStorageStore,
  SecureStorageStoreProvider,
} from '@pkgs/secure-storage-root-client-ts/solid';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
} from '@pkgs/sync-engine-client-ts/sync-status';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { profileRowSyncEngine } from './profile-row-sync-engine';

afterEach(cleanup);

type AuthPort = Parameters<typeof AuthClientProvider>[0]['port'];
type StoreArg = Parameters<typeof createSecureStorageStore>[0];

const PROFILE_ID = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';

function profileRow(username = 'alice'): ProfileRow {
  return {
    id: PROFILE_ID,
    created_at: null,
    username: markWritten('username', username),
    username_changed_at: null,
    avatar_config: null,
    account_kind: 'synthetic',
  };
}

function memoryStore(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  const storage: StoreArg = {
    getItem: (key) =>
      new Promise((resolve) => {
        resolve(map.get(key) ?? null);
      }),
    setItem: (key, value) =>
      new Promise<void>((resolve) => {
        map.set(key, value);

        resolve();
      }),
    deleteItem: (key) =>
      new Promise<void>((resolve) => {
        map.delete(key);

        resolve();
      }),
    peekItem: (key) => map.get(key) ?? null,
  };
  return createSecureStorageStore(storage);
}

function stubAuthClient(): AuthPort {
  const snapshot = { session: null, isHydrated: true, error: null };
  return {
    provider: 'test',
    session: {
      getSnapshot: () => snapshot,
      subscribe: () => () => undefined,
      refresh: () => Promise.resolve(undefined),
    },
    signIn: () => Promise.resolve(undefined),
    requestEmailLink: () => Promise.resolve(undefined),
    signInWithEmailLink: () => Promise.resolve(undefined),
    signOut: () => Promise.resolve(undefined),
    signOutEverywhere: () => Promise.resolve(undefined),
    listIdentities: () => Promise.resolve([]),
    prepareLink: () => Promise.resolve(undefined),
    linkProvider: () => Promise.resolve(undefined),
    unlinkProvider: () => Promise.resolve([]),
    createSeparateAccount: () => Promise.resolve(undefined),
    getFreshToken: () => Promise.resolve(null),
  };
}

function createProfileTestEngine(syncError = true) {
  let rows: readonly ProfileRow[] = [];
  const hydrated = true;
  const watchListeners = new Set<() => void>();
  const statusSnapshot: SyncEngineStatus = {
    ...INITIAL_SYNC_STATUS,
    hasEverSynced: !syncError,
    lastError: syncError ? 'offline' : null,
  };
  const base = profileRowSyncEngine({
    getSnapshot: () => rows,
    getHydrated: () => hydrated,
    subscribe: (listener) => {
      watchListeners.add(listener);
      return () => watchListeners.delete(listener);
    },
    onWatch: () => undefined,
  });
  const engine: Parameters<typeof SyncEngineProvider>[0]['value'] = {
    ...base,
    status: {
      getSnapshot: () => statusSnapshot,
      subscribe: () => () => undefined,
    },
  };
  return {
    engine,
    emitRow: (next: readonly ProfileRow[]) => {
      rows = next;
      for (const listener of watchListeners) listener();
      flush();
    },
  };
}

function OwnProfileProbe() {
  const own = useOwnProfile();
  return (
    <>
      <Observation testId="status">{own.status()}</Observation>
      <Observation testId="profile-id">{own.profileId() ?? 'none'}</Observation>
      <Observation testId="username">
        {storedText(own.identity()?.username ?? null) ?? 'none'}
      </Observation>
    </>
  );
}

function deferredMutate() {
  const { promise, resolve } =
    Promise.withResolvers<Awaited<ReturnType<MutationClient['mutate']>>>();
  const client: MutationClient = {
    query: () => Promise.resolve([]),
    mutate: () => promise,
    drain: () => Promise.resolve(undefined),
  };
  return { client, resolveMutate: resolve };
}

test('useOwnProfile stays loading while profileId is null even when firstSyncError is true', async () => {
  const store = memoryStore();
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  const { engine } = createProfileTestEngine(true);

  renderWithI18n(() => (
    <ModerationProvider rules={shippedModerationRules()}>
      <SecureStorageStoreProvider value={store}>
        <SyncEngineProvider value={engine}>
          <OwnProfileProbe />
        </SyncEngineProvider>
      </SecureStorageStoreProvider>
    </ModerationProvider>
  ));

  expect(screen.getByTestId('profile-id').textContent).toBe('none');
  expect(screen.getByTestId('status').textContent).toBe('loading');
});

test('useOwnProfile stays loading during bootstrap settling and ensured before local row arrives, then becomes ready', async () => {
  const store = memoryStore({ [LAST_LOCAL_ACCOUNT_ID_KEY]: PROFILE_ID });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  const { engine, emitRow } = createProfileTestEngine(true);
  const { client, resolveMutate } = deferredMutate();

  renderWithI18n(() => (
    <ModerationProvider rules={shippedModerationRules()}>
      <SecureStorageStoreProvider value={store}>
        <AuthClientProvider port={stubAuthClient()}>
          <SyncEngineProvider value={engine}>
            <MutationClientContext value={client}>
              <ProfileProvider>
                <OwnProfileProbe />
              </ProfileProvider>
            </MutationClientContext>
          </SyncEngineProvider>
        </AuthClientProvider>
      </SecureStorageStoreProvider>
    </ModerationProvider>
  ));

  expect(screen.getByTestId('profile-id').textContent).toBe(PROFILE_ID);
  expect(screen.getByTestId('status').textContent).toBe('loading');

  resolveMutate({
    ok: true,
    mutationId: '00000000-0000-0000-0000-000000000001',
  });
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
  flush();

  expect(screen.getByTestId('status').textContent).toBe('loading');

  emitRow([profileRow('alice')]);
  await waitFor(() =>
    expect(screen.getByTestId('status').textContent).toBe('ready')
  );
  expect(screen.getByTestId('username').textContent).toBe('alice');
});

test('useOwnProfile transitions to failed when bootstrap fails and firstSyncError is true with no row', async () => {
  const store = memoryStore({ [LAST_LOCAL_ACCOUNT_ID_KEY]: PROFILE_ID });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  const { engine } = createProfileTestEngine(true);
  const { client, resolveMutate } = deferredMutate();

  const captured: Error[] = [];
  renderWithI18n(() => (
    <ModerationProvider rules={shippedModerationRules()}>
      <SecureStorageStoreProvider value={store}>
        <AuthClientProvider port={stubAuthClient()}>
          <SyncEngineProvider value={engine}>
            <MutationClientContext value={client}>
              <ProfileProvider onBootstrapError={(err) => captured.push(err)}>
                <OwnProfileProbe />
              </ProfileProvider>
            </MutationClientContext>
          </SyncEngineProvider>
        </AuthClientProvider>
      </SecureStorageStoreProvider>
    </ModerationProvider>
  ));

  expect(screen.getByTestId('status').textContent).toBe('loading');

  resolveMutate({
    ok: false,
    failures: [{ rule: 'ensureProfile', code: 'FAILED', message: 'boom' }],
  });

  await waitFor(() =>
    expect(screen.getByTestId('status').textContent).toBe('failed')
  );
  expect(
    captured.some((err) => err.message === 'Profile bootstrap failed')
  ).toBe(true);
});
