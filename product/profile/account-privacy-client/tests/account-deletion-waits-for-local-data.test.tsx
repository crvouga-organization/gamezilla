import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  LoggerProvider,
  type LoggerProviderProps,
} from '@platform/logger-client/solid';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { useAccountDeletion } from '@product/account-privacy-client/use-account-deletion';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function unusedMember(): never {
  throw new Error('test fake member is not used by this test');
}

function fakeSyncEngine(overrides: Partial<SyncEngine>): SyncEngine {
  return {
    db: {
      connect: unusedMember,
      disconnect: unusedMember,
      query: unusedMember,
      run: unusedMember,
      transaction: unusedMember,
      prepare: unusedMember,
    },
    watch: unusedMember,
    openQuery: unusedMember,
    connect: async () => undefined,
    disconnect: async () => undefined,
    clearLocalData: async () => undefined,
    waitForFirstSync: async () => undefined,
    refreshQueries: async () => undefined,
    subscribeQuery: unusedMember,
    subscribeQueries: unusedMember,
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, hasEverSynced: true }),
      subscribe: () => () => undefined,
    },
    mutationOutcome: unusedMember,
    mutationFeedback: unusedMember,
    listRejections: unusedMember,
    unheardRefusals: unusedMember,
    pendingMutationCount: unusedMember,
    wakeUploads: () => undefined,
    ensurePush: () => undefined,
    openOperation: unusedMember,
    blobs: { put: unusedMember },
    cancelUnacceptedMutation: unusedMember,
    registerMutationDrain: unusedMember,
    ...overrides,
  };
}

function slowAnswer() {
  let hydrated = false;
  let asked = false;
  const listeners = new Set<() => void>();
  const watch = () => {
    asked = true;
    return {
      getSnapshot: () => [],
      getHydrated: () => hydrated,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  };
  return {
    watch,
    asked: () => asked,
    answer: () => {
      hydrated = true;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function Probe() {
  const deletion = useAccountDeletion(unusedMember);
  return (
    <>
      <Observation testId="loading">{String(deletion.isLoading())}</Observation>
      <SampleAction run={deletion.review}>review</SampleAction>
      <Observation testId="confirming">
        {String(deletion.confirming())}
      </Observation>
    </>
  );
}

function silentLogger(): LoggerProviderProps['value'] {
  const logger: LoggerProviderProps['value'] = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => logger,
  };
  return logger;
}

function fakeAuthPort(): AuthClientPort {
  return {
    provider: 'better-auth',
    session: {
      getSnapshot: () => AUTH_SESSION_INITIAL,
      subscribe: () => () => undefined,
      refresh: async () => undefined,
    },
    signIn: unusedMember,
    requestEmailLink: unusedMember,
    signInWithEmailLink: unusedMember,
    signOut: unusedMember,
    signOutEverywhere: unusedMember,
    listIdentities: unusedMember,
    prepareLink: unusedMember,
    linkProvider: unusedMember,
    unlinkProvider: unusedMember,
    createSeparateAccount: unusedMember,
    getFreshToken: unusedMember,
  };
}

function fakeMutationClient(): MutationClient {
  return {
    query: unusedMember,
    mutate: unusedMember,
    drain: unusedMember,
  };
}

function mount(engine: SyncEngine) {
  const time = createHarnessClock();
  const storage = new SecureStorageStore({
    getItem: async () => null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <LoggerProvider value={silentLogger()}>
        <SecureStorageStoreProvider value={storage}>
          <AuthClientProvider port={fakeAuthPort()}>
            <IdProvider createId={() => 'id-1'} random={() => 0.5}>
              <MutationClientContext value={fakeMutationClient()}>
                <SyncEngineProvider value={engine}>
                  <Probe />
                </SyncEngineProvider>
              </MutationClientContext>
            </IdProvider>
          </AuthClientProvider>
        </SecureStorageStoreProvider>
      </LoggerProvider>
    </ClockProvider>
  ));
}

test('account deletion waits for receipts, permissions and the saved confirmation before review', async () => {
  const local = slowAnswer();
  const confirmation = slowAnswer();
  mount(
    fakeSyncEngine({ watch: local.watch, mutationFeedback: confirmation.watch })
  );
  await waitFor(() => expect(local.asked() && confirmation.asked()).toBe(true));
  expect(screen.getByTestId('loading').textContent).toBe('true');
  screen.getByText('review').click();
  flush();
  expect(screen.getByTestId('confirming').textContent).toBe('false');
  local.answer();
  expect(screen.getByTestId('loading').textContent).toBe('true');
  screen.getByText('review').click();
  flush();
  expect(screen.getByTestId('confirming').textContent).toBe('false');
  confirmation.answer();
  await waitFor(() =>
    expect(screen.getByTestId('loading').textContent).toBe('false')
  );
});
