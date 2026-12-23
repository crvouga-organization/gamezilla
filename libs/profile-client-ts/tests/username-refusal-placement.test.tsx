import { afterEach, expect, mock, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { markWritten } from '@libs/moderation-shared-ts/user-written';
import { ProfileHandleScreen } from '@libs/profile-client-ts/profile-handle-screen';
import { ProfileScreen } from '@libs/profile-client-ts/profile-screen';
import type { ProfileRow } from '@libs/profile-shared-ts/profile-row-sql';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import {
  createSecureStorageStore,
  SecureStorageStoreProvider,
} from '@pkgs/secure-storage-root-client-ts/solid';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import type { MutationFeedback } from '@pkgs/sync-engine-client-ts/mutation-status';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
} from '@pkgs/sync-engine-client-ts/sync-status';
import { acknowledgeWriteRejectionMutation } from '@pkgs/sync-engine-shared-ts/acknowledge-write-rejection';
import type { AppRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { profileRowSyncEngine } from './profile-row-sync-engine';

afterEach(cleanup);

type AuthPort = Parameters<typeof AuthClientProvider>[0]['port'];
type StoreArg = Parameters<typeof createSecureStorageStore>[0];

const PROFILE_ID = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';
const PHONE = { width: 414, height: 714 };

const ROUTER: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const STILL = {
  clock: { now: () => Date.parse('2026-12-22T00:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

const PROFILE_ROWS: readonly ProfileRow[] = [
  {
    id: PROFILE_ID,
    created_at: '2026-10-01T00:00:00.000Z',
    username: markWritten('username', 'alice_one'),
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

function createFeedbackEngine(
  initialFeedback: readonly MutationFeedback[],
  online: boolean
) {
  let feedbackRows = initialFeedback;
  const feedbackListeners = new Set<() => void>();
  const statusSnapshot: SyncEngineStatus = {
    ...INITIAL_SYNC_STATUS,
    online,
  };
  const base = profileRowSyncEngine({
    getSnapshot: () => PROFILE_ROWS,
    getHydrated: () => true,
    subscribe: () => () => undefined,
    onWatch: () => undefined,
  });
  const engine: SyncEngine = {
    ...base,
    status: {
      getSnapshot: () => statusSnapshot,
      subscribe: () => () => undefined,
    },
    unheardRefusals: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    mutationFeedback: () => ({
      getSnapshot: () => feedbackRows,
      getHydrated: () => true,
      subscribe: (listener) => {
        feedbackListeners.add(listener);
        return () => feedbackListeners.delete(listener);
      },
    }),
  };
  const setFeedback = (next: readonly MutationFeedback[]) => {
    feedbackRows = next;
    for (const listener of feedbackListeners) listener();
    flush();
  };
  return { engine, setFeedback };
}

function createSpyMutationClient() {
  const mutate = mock(
    async (_mutation: unknown, _args: unknown) =>
      ({ ok: true, mutationId: 'ack-id' }) as const
  );
  const client: MutationClient = {
    query: async () => [],
    mutate,
    drain: async () => undefined,
  };
  return { client, mutate };
}

async function mountWithProviders(
  engine: SyncEngine,
  client: MutationClient,
  renderScreen: () => JSX.Element
) {
  const store = memoryStore({ [LAST_LOCAL_ACCOUNT_ID_KEY]: PROFILE_ID });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  return renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <SecureStorageStoreProvider value={store}>
        <AuthClientProvider port={stubAuthClient()}>
          <TaskContext viewport={PHONE} destination={ROUTER} collection={PHONE}>
            <ModerationProvider rules={shippedModerationRules()}>
              <SyncEngineProvider value={engine}>
                <MutationClientContext value={client}>
                  {renderScreen()}
                </MutationClientContext>
              </SyncEngineProvider>
            </ModerationProvider>
          </TaskContext>
        </AuthClientProvider>
      </SecureStorageStoreProvider>
    </ClockProvider>
  ));
}

function createHarness(
  initialFeedback: readonly MutationFeedback[],
  online = true
) {
  const { engine, setFeedback } = createFeedbackEngine(initialFeedback, online);
  const { client, mutate } = createSpyMutationClient();
  const mount = (renderScreen: () => JSX.Element) =>
    mountWithProviders(engine, client, renderScreen);
  return { mount, mutate, setFeedback };
}

test('profile screen omits username form refusal errors', async () => {
  const { mount } = createHarness([
    {
      mutationId: 'cooldown-1',
      status: 'rejected',
      rejectionId: 'local:cooldown-1',
      code: 'USERNAME_COOLDOWN',
      message: 'Username was changed recently.',
    },
  ]);

  await mount(() => <ProfileScreen />);

  expect(screen.getByTestId(Handles.profileDisplayUsername).textContent).toBe(
    '@alice_one'
  );
  expect(screen.queryByTestId(Handles.profileUsernameRefusal)).toBeNull();
  expect(
    screen.queryByText(/You can change your username once every 24 hours/)
  ).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Choose a username' })
  ).toBeNull();
});

test('profile screen still shows pending offline username sync status', async () => {
  const { mount } = createHarness(
    [
      {
        mutationId: 'pending-1',
        status: 'pending',
        rejectionId: null,
        code: null,
        message: null,
      },
    ],
    false
  );

  await mount(() => <ProfileScreen />);

  expect(
    screen.getByTestId(Handles.profileUsernamePending).textContent
  ).toContain(
    'Your username change will be shared when the connection returns.'
  );
});

test('username form shows an unacknowledged refusal inline and acknowledges it on edit', async () => {
  const { mount, mutate } = createHarness([
    {
      mutationId: 'taken-1',
      status: 'rejected',
      rejectionId: 'local:taken-1',
      code: 'USERNAME_TAKEN',
      message: 'Username is taken.',
    },
  ]);

  await mount(() => <ProfileHandleScreen />);

  expect(
    screen.getByTestId(Handles.profileUsernameRefusal).textContent
  ).toContain('Username is taken');

  const input = screen.getByRole('textbox', { name: 'Username' });
  fireEvent.input(input, { target: { value: 'alice_two' } });
  flush();

  expect(screen.queryByTestId(Handles.profileUsernameRefusal)).toBeNull();
  expect(mutate).toHaveBeenCalledWith(acknowledgeWriteRejectionMutation, {
    mutationId: 'taken-1',
  });
});

test('username form acknowledges a seen refusal when leaving, but leaves pending changes unacknowledged', async () => {
  const refused = createHarness([
    {
      mutationId: 'cooldown-2',
      status: 'rejected',
      rejectionId: 'local:cooldown-2',
      code: 'USERNAME_COOLDOWN',
      message: 'Username was changed recently.',
    },
  ]);
  const refusedRender = await refused.mount(() => <ProfileHandleScreen />);
  expect(
    screen.getByTestId(Handles.profileUsernameRefusal).textContent
  ).toContain('You can change your username once every 24 hours.');
  refusedRender.unmount();
  expect(refused.mutate).toHaveBeenCalledWith(
    acknowledgeWriteRejectionMutation,
    { mutationId: 'cooldown-2' }
  );

  cleanup();

  const pending = createHarness(
    [
      {
        mutationId: 'offline-1',
        status: 'pending',
        rejectionId: null,
        code: null,
        message: null,
      },
    ],
    false
  );
  const pendingRender = await pending.mount(() => <ProfileHandleScreen />);
  expect(
    screen.getByTestId(Handles.profileUsernamePending).textContent
  ).toContain(
    'Your username change will be shared when the connection returns.'
  );
  pendingRender.unmount();
  expect(pending.mutate).not.toHaveBeenCalled();
});

test('username form acknowledges a refusal that arrives after the user already edited the field', async () => {
  const { mount, mutate, setFeedback } = createHarness([
    {
      mutationId: 'in-flight-1',
      status: 'pending',
      rejectionId: null,
      code: null,
      message: null,
    },
  ]);

  await mount(() => <ProfileHandleScreen />);
  const input = screen.getByRole('textbox', { name: 'Username' });
  fireEvent.input(input, { target: { value: 'alice_next' } });
  flush();

  setFeedback([
    {
      mutationId: 'in-flight-1',
      status: 'rejected',
      rejectionId: 'local:in-flight-1',
      code: 'USERNAME_TAKEN',
      message: 'Username is taken.',
    },
  ]);

  expect(screen.queryByTestId(Handles.profileUsernameRefusal)).toBeNull();
  expect(mutate).toHaveBeenCalledWith(acknowledgeWriteRejectionMutation, {
    mutationId: 'in-flight-1',
  });
});
