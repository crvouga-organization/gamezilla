import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import {
  createSecureStorageStore,
  SecureStorageStoreProvider,
} from '@platform/secure-storage-client/solid';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { PrimaryJourney } from '@platform/ui-semantic-client/semantic-section';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { moderationAlias } from '@product/moderation-shared/alias';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import { ProfileScreen } from '@product/profile-client/profile-screen';
import type { ProfileRow } from '@product/profile-shared/profile-row-sql';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { profileRowSyncEngine } from './profile-row-sync-engine';

afterEach(cleanup);

type AuthPort = Parameters<typeof AuthClientProvider>[0]['port'];
type StoreArg = Parameters<typeof createSecureStorageStore>[0];

const PROFILE_ID = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';
const DESKTOP = { width: 1280, height: 900 };

const STILL = {
  clock: { now: () => Date.parse('2026-12-23T00:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

const MODERATED_PROFILE_ROWS: readonly ProfileRow[] = [
  {
    id: PROFILE_ID,
    created_at: '2026-10-01T00:00:00.000Z',
    username: markWritten('username', 'support_staff'),
    username_changed_at: '2026-12-21T20:00:00.000Z',
    avatar_config: null,
    account_kind: 'human',
  },
];

function memoryStore(initial: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial));
  const storage: StoreArg = {
    getItem: async (key) => map.get(key) ?? null,
    setItem: async (key, value) => {
      map.set(key, value);
    },
    deleteItem: async (key) => {
      map.delete(key);
    },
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
      refresh: async () => undefined,
    },
    signIn: async () => undefined,
    requestEmailLink: async () => undefined,
    signInWithEmailLink: async () => undefined,
    signOut: async () => undefined,
    signOutEverywhere: async () => undefined,
    listIdentities: async () => [],
    prepareLink: async () => undefined,
    linkProvider: async () => undefined,
    unlinkProvider: async () => [],
    createSeparateAccount: async () => undefined,
    getFreshToken: async () => null,
  };
}

function createProfileEngine(): SyncEngine {
  const base = profileRowSyncEngine({
    getSnapshot: () => MODERATED_PROFILE_ROWS,
    getHydrated: () => true,
    subscribe: () => () => undefined,
    onWatch: () => undefined,
  });
  return {
    ...base,
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
    unheardRefusals: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    mutationFeedback: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
  };
}

const STUB_CLIENT: MutationClient = {
  query: async () => [],
  mutate: async () => ({ ok: true, mutationId: 'noop' }) as const,
  drain: async () => undefined,
};

test('stand-in username toast offers an action linking to /profile/handle and hides when leaving the profile pane', async () => {
  const push = mock<AppRouter['push']>(() => undefined);
  const router: AppRouter = {
    push,
    replace: () => undefined,
    back: () => undefined,
    canGoBack: () => false,
  };
  const [profileActive, setProfileActive] = createSignal(true);
  const store = memoryStore({ [LAST_LOCAL_ACCOUNT_ID_KEY]: PROFILE_ID });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);

  renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <SecureStorageStoreProvider value={store}>
        <AuthClientProvider port={stubAuthClient()}>
          <TaskContext
            viewport={DESKTOP}
            destination={router}
            collection={DESKTOP}
          >
            <ModerationProvider rules={shippedModerationRules()}>
              <SyncEngineProvider value={createProfileEngine()}>
                <MutationClientContext value={STUB_CLIENT}>
                  <PrimaryJourney
                    purpose="retained-pane"
                    paneId="/profile"
                    active={profileActive}
                  >
                    <ProfileScreen />
                  </PrimaryJourney>
                </MutationClientContext>
              </SyncEngineProvider>
            </ModerationProvider>
          </TaskContext>
        </AuthClientProvider>
      </SecureStorageStoreProvider>
    </ClockProvider>
  ));

  const alias = moderationAlias(PROFILE_ID);
  expect(screen.queryByTestId('profile-share')).toBeNull();
  const notice = screen.getByTestId(Handles.profileStandInNotice);
  expect(notice.textContent).toContain(
    `Other people see you as ${alias} until you choose a new username`
  );
  expect(notice.closest('[data-component="ToastStack"]')).not.toBeNull();

  const action = screen.getByTestId(Handles.profileStandInAction);
  expect(notice.contains(action)).toBe(true);
  expect(action.textContent).toBe('Choose a username');

  fireEvent.click(action);
  expect(push).toHaveBeenCalledWith('/profile/handle');

  setProfileActive(false);
  flush();
  expect(screen.queryByTestId(Handles.profileStandInNotice)).toBeNull();

  setProfileActive(true);
  flush();
  expect(screen.getByTestId(Handles.profileStandInNotice)).toBeDefined();
});
