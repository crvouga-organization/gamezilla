import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import {
  type ClockContextValue,
  ClockProvider,
} from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LoggerProvider } from '@platform/logger-client/solid';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { AuthModalsProvider } from '@product/auth-client/auth-modals-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { DenialSurface } from '@product/permissions-client/denial-surface';
import { Gated } from '@product/permissions-client/gated';
import { useMatchedGameAllowance } from '@product/permissions-client/use-can';
import { usePermissions } from '@product/permissions-client/use-permissions';
import { usePrivacyDecision } from '@product/permissions-client/use-privacy-decision';
import { useRefusalWords } from '@product/permissions-client/use-refusal-words';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { ACCOUNT_PROOF_MAX_AGE_MS } from '@product/permissions-shared/privacy-permission';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { type Component, flush } from 'solid-js';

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
    notifyLocalMutation: () => undefined,
    ensurePush: () => undefined,
    openOperation: unusedMember,
    blobs: { put: unusedMember },
    cancelUnacceptedMutation: unusedMember,
    registerMutationDrain: unusedMember,
    ...overrides,
  };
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

function slowLocalDatabase() {
  let hydrated = false;
  let asked = false;
  const listeners = new Set<() => void>();
  const engine = fakeSyncEngine({
    watch: () => {
      asked = true;
      return {
        getSnapshot: () => [],
        getHydrated: () => hydrated,
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    },
  });
  return {
    engine,
    asked: () => asked,
    answer: () => {
      hydrated = true;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function Probe() {
  const permissions = usePermissions();
  return (
    <>
      <Observation testId="loading">
        {String(permissions.isLoading())}
      </Observation>
      <Observation testId="remaining">
        {String(permissions.remaining('puzzle.rated.solve'))}
      </Observation>
      <Gated action={ACTION.puzzleRatedSolve} onDenied={() => undefined}>
        <Observation>Start rated puzzle</Observation>
      </Gated>
    </>
  );
}

function mount(
  engine: SyncEngine,
  Content: Component = Probe,
  time: ClockContextValue = createHarnessClock()
) {
  const storage = new SecureStorageStore({
    getItem: async () => null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  renderWithI18n(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={time.visibility}
    >
      <SecureStorageStoreProvider value={storage}>
        <AuthClientProvider port={fakeAuthPort()}>
          <IdProvider createId={() => 'id-1'} random={() => 0.5}>
            <MutationClientContext value={fakeMutationClient()}>
              <SyncEngineProvider value={engine}>
                <Content />
              </SyncEngineProvider>
            </MutationClientContext>
          </IdProvider>
        </AuthClientProvider>
      </SecureStorageStoreProvider>
    </ClockProvider>
  ));
  return storage;
}

test('permissions are deciding, with no allowance counted and no gated control drawn, until the local data answers', async () => {
  const device = slowLocalDatabase();
  mount(device.engine);
  await waitFor(() => expect(device.asked()).toBe(true));
  expect(screen.getByTestId('loading').textContent).toBe('true');
  expect(screen.getByTestId('remaining').textContent).toBe('null');
  expect(screen.queryByText('Start rated puzzle')).toBeNull();
  device.answer();
  await waitFor(() =>
    expect(screen.getByTestId('loading').textContent).toBe('false')
  );
});

const quietLogger: Parameters<typeof LoggerProvider>[0]['value'] = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => quietLogger,
};

function MatchedLimit() {
  const allowance = useMatchedGameAllowance(() =>
    Array.from({ length: 15 }, () => 0)
  );
  const words = useRefusalWords();
  return (
    <>
      <DenialSurface decision={allowance.decision()} scope="task" />
      <Observation testId="limit">
        {String(allowance.decision().limit)}
      </Observation>
      <Observation testId="refusal">
        {words({ message: 'denied', meta: { decision: allowance.decision() } })}
      </Observation>
    </>
  );
}

test('a matched game limit offers guests sign-in and signed-in players their usage and reset', async () => {
  const device = slowLocalDatabase();
  const push = mock(() => undefined);
  const storage = mount(device.engine, () => (
    <TaskContext
      destination={{
        push,
        back: unusedMember,
        replace: unusedMember,
        canGoBack: () => true,
      }}
    >
      <LoggerProvider value={quietLogger}>
        <ConfigServiceProvider value={{ getApiUrl: () => '' }}>
          <AuthModalsProvider>
            <MatchedLimit />
          </AuthModalsProvider>
        </ConfigServiceProvider>
      </LoggerProvider>
    </TaskContext>
  ));
  device.answer();
  await waitFor(() =>
    expect(screen.getByTestId('limit').textContent).toBe('10')
  );
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeDefined();
  expect(screen.getByTestId('refusal').textContent).toContain(
    'Sign in for 15 daily games'
  );

  storage.setValue(
    LAST_LOCAL_ACCOUNT_ID_KEY,
    '0b8f6c52-6a0b-4d9e-9c3e-2f1f5d0a7c11'
  );
  storage.setValue(SESSION_TOKEN_KEY, 'session-token');
  flush();
  await waitFor(() =>
    expect(screen.getByTestId('limit').textContent).toBe('15')
  );
  const denial = screen.getByTestId('permission-denial');
  expect(denial.textContent).not.toMatch(/sign in|recharge/i);
  expect(denial.textContent).toContain('midnight UTC');
  expect(screen.getByTestId('refusal').textContent).not.toMatch(
    /sign in|recharge/i
  );
  fireEvent.click(screen.getByRole('button', { name: 'View usage' }));
  expect(push).toHaveBeenCalledWith('/more/usage');
});

test('a device that slept through midnight UTC offers the new day of matched games when it wakes up', async () => {
  const device = slowLocalDatabase();
  const { clock: awake, timers } = createHarnessClock({ startMs: 0 });
  let sleptMs = 0;
  let wakeUp = (): void => undefined;
  function MatchedGames() {
    const allowance = useMatchedGameAllowance(() =>
      Array.from({ length: 15 }, () => 0)
    );
    return (
      <Observation testId="online-game">
        {allowance.decision().allowed ? 'offered' : 'used up'}
      </Observation>
    );
  }
  mount(device.engine, MatchedGames, {
    clock: { now: () => awake.now() + sleptMs },
    timers,
    visibility: {
      isVisible: () => true,
      subscribe: (onChange) => {
        wakeUp = onChange;
        return () => undefined;
      },
    },
  });
  device.answer();
  await waitFor(() =>
    expect(screen.getByTestId('online-game').textContent).toBe('used up')
  );
  sleptMs = 24 * 60 * 60 * 1000;
  wakeUp();
  awake.advance(0);
  flush();
  expect(screen.getByTestId('online-game').textContent).toBe('offered');
});

test('a privacy decision expires while the same screen stays open', () => {
  const time = createHarnessClock({ startMs: 0 });
  const engine = fakeSyncEngine({
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: true }),
      subscribe: () => () => undefined,
    },
  });
  const port: AuthClientPort = {
    ...fakeAuthPort(),
    session: {
      ...fakeAuthPort().session,
      getSnapshot: () => ({
        session: {
          externalUserId: 'alex',
          accountId: 'alex',
          email: null,
          expiresAt: null,
          authenticatedAt: new Date(0),
        },
        isHydrated: true,
        error: null,
      }),
    },
  };
  function PrivacyProbe() {
    const decide = usePrivacyDecision();
    const access = () =>
      decide('export', { allowed: true, policyVersion: '1' });
    return (
      <Observation testId="access">{access().reason ?? 'allowed'}</Observation>
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <AuthClientProvider port={port}>
        <SyncEngineProvider value={engine}>
          <PrivacyProbe />
        </SyncEngineProvider>
      </AuthClientProvider>
    </ClockProvider>
  ));
  time.clock.advance(ACCOUNT_PROOF_MAX_AGE_MS - 1);
  flush();
  expect(screen.getByTestId('access').textContent).toBe('allowed');
  time.clock.advance(1);
  flush();
  expect(screen.getByTestId('access').textContent).toBe(
    'requires_recent_proof'
  );
});
