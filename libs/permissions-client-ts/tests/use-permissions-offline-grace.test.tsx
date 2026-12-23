import { afterEach, expect, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { usePermissions } from '@libs/permissions-client-ts/use-permissions';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@libs/permissions-shared-ts/permission-policy';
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
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const ME = '0b8f6c52-6a0b-4d9e-9c3e-2f1f5d0a7c11';
const NOW_MS = Date.parse('2026-12-19T12:00:00.000Z');
const GRACE_MS = 3_600_000;
const STALE_SYNC_MS = NOW_MS - 2 * GRACE_MS;

const OFFLINE_GRACE_QUOTA_POLICY = {
  ...DEFAULT_PERMISSION_POLICY,
  roles: {
    signed_in_basic: {
      when: { auth: 'verified' as const },
      quotas: {
        [ACTION.puzzleRatedSolve]: { limit: 2, window: 'day' as const },
      },
    },
    signed_in_active: {
      when: { auth: 'verified' as const, membership: 'active' as const },
      quotas: {
        [ACTION.puzzleRatedSolve]: { limit: null, window: 'day' as const },
      },
    },
  },
};

type Row = Record<string, unknown>;

const CONFIG_ROWS: readonly Row[] = [
  { id: 'billing_enabled', value: 'true', deleted_at: null },
  { id: 'billing_grace_period_ms', value: String(GRACE_MS), deleted_at: null },
  {
    id: 'permission_policy',
    value: JSON.stringify(OFFLINE_GRACE_QUOTA_POLICY),
    deleted_at: null,
  },
];

const SUB_ROWS: readonly Row[] = [
  {
    status: 'active',
    current_period_end: '2030-01-01T00:00:00.000Z',
    cancel_at_period_end: 0,
    confirmed_at: new Date(NOW_MS).toISOString(),
  },
];

function isRowsOf<T extends Row>(rows: readonly Row[]): rows is T[] {
  return rows.every((row) => typeof row === 'object');
}

function rowsFor<T extends Row>(querySql: string): T[] {
  const rows: Row[] = querySql.includes('FROM client_config')
    ? [...CONFIG_ROWS]
    : querySql.includes('FROM billing_subscriptions')
      ? [...SUB_ROWS]
      : [];
  if (!isRowsOf<T>(rows)) throw new TypeError('rows must be records');
  return rows;
}

function unused(): never {
  throw new Error('not used');
}

function fakeAuthPort(): AuthClientPort {
  return {
    provider: 'better-auth',
    session: {
      getSnapshot: () => AUTH_SESSION_INITIAL,
      subscribe: () => () => undefined,
      refresh: () => Promise.resolve(undefined),
    },
    signIn: unused,
    requestEmailLink: unused,
    signInWithEmailLink: unused,
    signOut: unused,
    signOutEverywhere: unused,
    listIdentities: unused,
    prepareLink: unused,
    linkProvider: unused,
    unlinkProvider: unused,
    createSeparateAccount: unused,
    getFreshToken: unused,
  };
}

function fakeSyncEngine(lastSyncedAtMs: number | null): SyncEngine {
  return {
    db: {
      connect: unused,
      disconnect: unused,
      query: unused,
      run: unused,
      transaction: unused,
      prepare: unused,
    },
    watch: (query) => ({
      getSnapshot: () => rowsFor(query.sql),
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    openQuery: unused,
    connect: () => Promise.resolve(undefined),
    disconnect: () => Promise.resolve(undefined),
    clearLocalData: () => Promise.resolve(undefined),
    waitForFirstSync: () => Promise.resolve(undefined),
    refreshQueries: () => Promise.resolve(undefined),
    subscribeQuery: unused,
    subscribeQueries: unused,
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        hasEverSynced: true,
        online: false,
        lastSyncedAtMs,
      }),
      subscribe: () => () => undefined,
    },
    mutationOutcome: unused,
    mutationFeedback: unused,
    listRejections: unused,
    unheardRefusals: unused,
    pendingMutationCount: unused,
    wakeUploads: () => undefined,
    notifyLocalMutation: () => undefined,
    ensurePush: () => undefined,
    openOperation: unused,
    blobs: { put: unused },
    cancelUnacceptedMutation: unused,
    registerMutationDrain: unused,
  };
}

test('usePermissions.consume passes lastSyncedAtMs so offline grace expiry matches useAccessFacts', async () => {
  const time = createHarnessClock({ startMs: NOW_MS });
  const stored: Record<string, string> = {
    lastLocalAccountId: ME,
    sessionToken: 'session-token',
  };
  const storage = new SecureStorageStore({
    getItem: (key: string) =>
      new Promise((resolve) => {
        resolve(stored[key] ?? null);
      }),
    setItem: () => Promise.resolve(undefined),
    deleteItem: () => Promise.resolve(undefined),
  });
  const mutationClient: MutationClient = {
    query: (q) => Promise.resolve(rowsFor(q.sql)),
    drain: () => Promise.resolve(undefined),
    mutate: () => Promise.resolve({ ok: true, mutationId: 'm-1' }),
  };

  let api: ReturnType<typeof usePermissions> | undefined;
  function Probe() {
    api = usePermissions();
    return null;
  }

  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SecureStorageStoreProvider value={storage}>
        <AuthClientProvider port={fakeAuthPort()}>
          <IdProvider createId={() => 'id-1'} random={() => 0.5}>
            <MutationClientContext value={mutationClient}>
              <SyncEngineProvider value={fakeSyncEngine(STALE_SYNC_MS)}>
                <Probe />
              </SyncEngineProvider>
            </MutationClientContext>
          </IdProvider>
        </AuthClientProvider>
      </SecureStorageStoreProvider>
    </ClockProvider>
  ));

  for (let i = 0; i < 20; i += 1) {
    await Promise.resolve();
    flush();
  }

  if (!api) throw new Error('permissions hook did not mount');
  const canDecision = api.can(ACTION.puzzleRatedSolve);
  const consumeDecision = await api.consume(ACTION.puzzleRatedSolve, 'k-1');
  expect(canDecision.limit).toBe(2);
  expect(consumeDecision.limit).toBe(2);
});
