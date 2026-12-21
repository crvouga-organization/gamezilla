import { afterEach, expect, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { Gated } from '@libs/permissions-client-ts/gated';
import { usePermissions } from '@libs/permissions-client-ts/use-permissions';
import { usePrivacyDecision } from '@libs/permissions-client-ts/use-privacy-decision';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import { ACCOUNT_PROOF_MAX_AGE_MS } from '@libs/permissions-shared-ts/privacy-permission';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import { AUTH_SESSION_INITIAL } from '@pkgs/auth-root-shared-ts/auth-session-state';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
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
    connect: () => Promise.resolve(undefined),
    disconnect: () => Promise.resolve(undefined),
    clearLocalData: () => Promise.resolve(undefined),
    waitForFirstSync: () => Promise.resolve(undefined),
    refreshQueries: () => Promise.resolve(undefined),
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
      refresh: () => Promise.resolve(undefined),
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

function mount(engine: SyncEngine) {
  const time = createHarnessClock();
  const storage = new SecureStorageStore({
    getItem: () => Promise.resolve(null),
    setItem: () => Promise.resolve(undefined),
    deleteItem: () => Promise.resolve(undefined),
  });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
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
    </ClockProvider>
  ));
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
