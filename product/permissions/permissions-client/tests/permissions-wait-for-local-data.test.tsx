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
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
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
import {
  useCan,
  useMatchedGameAllowance,
} from '@product/permissions-client/use-can';
import { usePermissions } from '@product/permissions-client/use-permissions';
import { usePrivacyDecision } from '@product/permissions-client/use-privacy-decision';
import { useRefusalWords } from '@product/permissions-client/use-refusal-words';
import type { RuleRow } from '@product/permissions-shared/access-rules';
import {
  ACTION,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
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

function isRowsOf<T extends Record<string, unknown>>(
  rows: Record<string, unknown>[]
): rows is T[] {
  return rows.every((row) => typeof row === 'object');
}

function slowLocalDatabase(
  policy?: ReturnType<typeof buildPermissionPolicy>,
  rules: RuleRow[] = []
) {
  let hydrated = false;
  let asked = false;
  const listeners = new Set<() => void>();
  const engine = fakeSyncEngine({
    watch: <T extends Record<string, unknown>>(query: { sql: string }) => {
      asked = true;
      const rows =
        policy && query.sql.includes('FROM client_config')
          ? [
              {
                id: 'permission_policy',
                value: JSON.stringify(policy),
                deleted_at: null,
              },
            ]
          : query.sql.includes('FROM permissions_rules')
            ? rules
            : [];
      if (!isRowsOf<T>(rows)) throw new TypeError('expected records');
      return {
        getSnapshot: () => (hydrated ? rows : []),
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

test('a configured matched game limit offers guests and signed-in players their usage and reset', async () => {
  const device = slowLocalDatabase(
    buildPermissionPolicy({
      usageLimits: { matchedGames: { guest: 10, account: 15 } },
    })
  );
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
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  expect(screen.getByRole('button', { name: 'View usage' })).toBeDefined();
  expect(screen.getByTestId('refusal').textContent).toContain('midnight UTC');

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
  const device = slowLocalDatabase(
    buildPermissionPolicy({
      usageLimits: { matchedGames: { guest: 10, account: 15 } },
    })
  );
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

test('a cached private theme grant follows its owner and expires on an open screen', async () => {
  const time = createHarnessClock({ startMs: 0 });
  const alice = '0b8f6c52-6a0b-4d9e-9c3e-2f1f5d0a7c11';
  const bob = '2d9e28fb-06a6-4eef-975f-6bd11c9634c1';
  const device = slowLocalDatabase(undefined, [
    {
      id: 'grant',
      owner_id: alice,
      revision: 1,
      settings: {
        [PERMISSION.profileApplyTheme]: { value: true, expiresAtMs: 1000 },
      },
    },
  ]);
  function ThemeProbe() {
    const apply = useCan(PERMISSION.profileApplyTheme);
    return <Observation testId="can-apply">{String(apply())}</Observation>;
  }
  const storage = mount(device.engine, ThemeProbe, time);
  const canApply = () => screen.getByTestId('can-apply').textContent;
  device.answer();
  storage.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, alice);
  storage.setValue(SESSION_TOKEN_KEY, 'session-token');
  await waitFor(() => expect(canApply()).toBe('true'));
  storage.setValue(SESSION_TOKEN_KEY, null);
  flush();
  expect(canApply()).toBe('false');
  storage.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, bob);
  storage.setValue(SESSION_TOKEN_KEY, 'session-token');
  flush();
  expect(canApply()).toBe('false');
  storage.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, alice);
  time.clock.advance(999);
  flush();
  expect(canApply()).toBe('true');
  time.clock.advance(1);
  flush();
  expect(canApply()).toBe('false');
});
