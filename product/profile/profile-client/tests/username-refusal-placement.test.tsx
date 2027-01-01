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
import { acknowledgeWriteRejectionMutation } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import type {
  MutateResult,
  MutationFailure,
} from '@platform/sync-engine-shared/mutations-types';
import type { MutationFeedback } from '@platform/sync-engine-snapshots-client/mutation-status';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
} from '@platform/sync-engine-snapshots-client/sync-status';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import { ProfileHandleScreen } from '@product/profile-client/profile-handle-screen';
import { ProfileScreen } from '@product/profile-client/profile-screen';
import type { ProfileRow } from '@product/profile-shared/profile-row-sql';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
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

function createSpyMutationClient(refusal?: MutationFailure) {
  const mutate = mock(
    async (_mutation: unknown, _args: unknown): Promise<MutateResult> =>
      refusal === undefined
        ? { ok: true, mutationId: 'ack-id' }
        : { ok: false, failures: [refusal] }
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
  renderScreen: () => JSX.Element,
  store = memoryStore({ [LAST_LOCAL_ACCOUNT_ID_KEY]: PROFILE_ID })
) {
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  return renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <SecureStorageStoreProvider value={store}>
        <AuthClientProvider port={stubAuthClient()}>
          <TaskContext
            scope="conversation"
            viewport={PHONE}
            destination={ROUTER}
            collection={PHONE}
          >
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

test('checking a missing profile retains the username until the player explicitly saves', async () => {
  const store = memoryStore({});
  const { engine } = createFeedbackEngine([], true);
  const { client, mutate } = createSpyMutationClient();
  const pending = Promise.withResolvers<void>();
  const refreshQueries = mock(() => pending.promise);
  await mountWithProviders(
    { ...engine, refreshQueries },
    client,
    () => <ProfileHandleScreen />,
    store
  );
  const field = screen.getByRole('textbox', { name: 'Username' });
  fireEvent.input(field, { target: { value: 'alice_next' } });
  flush();
  expect(field).toHaveAccessibleDescription(/profile isn’t ready/i);
  expect(field).not.toHaveAttribute('aria-invalid', 'true');
  const check = screen.getByRole('button', { name: 'Check profile' });
  check.click();
  expect(await screen.findByText(/checking your profile/i)).toHaveRole(
    'status'
  );
  expect(refreshQueries).toHaveBeenCalledTimes(1);
  expect(mutate).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('alice_next')).toBe(field);
  pending.reject(new Error('offline'));
  await waitFor(() => expect(field).toHaveAccessibleDescription(/try again/i));
  expect(check).toBeEnabled();
  expect(screen.getByDisplayValue('alice_next')).toBe(field);
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, PROFILE_ID);
  flush();
  expect(field).toHaveAccessibleDescription(/3 to 32/);
  expect(field).not.toHaveAccessibleDescription(/isn’t ready/);
  expect(screen.getByDisplayValue('alice_next')).toBe(field);
  expect(mutate).not.toHaveBeenCalled();
  screen.getByRole('button', { name: 'Save' }).click();
  await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1));
  expect(mutate.mock.calls[0]?.[1]).toEqual({ username: 'alice_next' });
});

function createHarness(
  initialFeedback: readonly MutationFeedback[],
  online = true,
  refusal?: MutationFailure
) {
  const { engine, setFeedback } = createFeedbackEngine(initialFeedback, online);
  const { client, mutate } = createSpyMutationClient(refusal);
  const mount = (renderScreen: () => JSX.Element) =>
    mountWithProviders(engine, client, renderScreen);
  return { mount, mutate, setFeedback };
}

test('profile screen omits username form refusal errors', async () => {
  const { mount } = createHarness([
    {
      mutationId: 'taken-0',
      status: 'rejected',
      rejectionId: 'local:taken-0',
      code: 'USERNAME_TAKEN',
      message: 'Username is taken.',
    },
  ]);

  await mount(() => <ProfileScreen />);

  expect(screen.getByTestId(Handles.profileDisplayUsername).textContent).toBe(
    '@alice_one'
  );
  expect(screen.queryByTestId(Handles.profileUsernameRefusal)).toBeNull();
  expect(screen.queryByText(/Username is taken/)).toBeNull();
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
      mutationId: 'taken-2',
      status: 'rejected',
      rejectionId: 'local:taken-2',
      code: 'USERNAME_TAKEN',
      message: 'Username is taken.',
    },
  ]);
  const refusedRender = await refused.mount(() => <ProfileHandleScreen />);
  expect(
    screen.getByTestId(Handles.profileUsernameRefusal).textContent
  ).toContain('Username is taken');
  refusedRender.unmount();
  expect(refused.mutate).toHaveBeenCalledWith(
    acknowledgeWriteRejectionMutation,
    { mutationId: 'taken-2' }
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

// regression: saving-a-refused-name-again-answered-nothing
test('every press of Save on a name that is refused is answered', async () => {
  const { mount } = createHarness([], true, {
    rule: 'username',
    code: 'USERNAME_TOO_SHORT',
    message: 'Too short',
  });
  await mount(() => <ProfileHandleScreen />);
  const says = 'Username needs at least 3 characters';
  const said = (): readonly string[] =>
    [
      ...screen.queryAllByTestId(Handles.profileUsernameRefusal),
      ...screen.queryAllByTestId('toast'),
    ].map(({ textContent }) => textContent);
  const save = async (): Promise<void> => {
    fireEvent.click(screen.getByTestId(Handles.profileUsernameSave));
    await new Promise<void>((resolve) => setImmediate(resolve));
    flush();
  };

  fireEvent.input(screen.getByRole('textbox', { name: 'Username' }), {
    target: { value: 'av' },
  });
  flush();
  expect(said()).toEqual([]);

  await save();
  expect(said()).toEqual([says]);

  await save();
  expect(said()).toHaveLength(2);
  expect(said()[1]).toContain(says);
});
