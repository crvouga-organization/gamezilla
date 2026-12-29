import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import {
  createHarnessClock,
  type HarnessClockBundle,
} from '@platform/clock-shared/harness-clock';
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
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { usePermissions } from '@product/permissions-client/use-permissions';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { cleanup, screen } from '@solidjs/testing-library';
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

function rowsFor<T extends Row>(
  querySql: string,
  ledger: readonly Row[] = []
): T[] {
  const rows: Row[] = querySql.includes('FROM client_config')
    ? [...CONFIG_ROWS]
    : querySql.includes('FROM billing_subscriptions')
      ? [...SUB_ROWS]
      : querySql.includes('FROM permissions_quota_ledger')
        ? [...ledger]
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
      refresh: async () => undefined,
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

function fakeSyncEngine(
  lastSyncedAtMs: number | null,
  ledger: readonly Row[]
): SyncEngine {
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
      getSnapshot: () => rowsFor(query.sql, ledger),
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    openQuery: unused,
    connect: async () => undefined,
    disconnect: async () => undefined,
    clearLocalData: async () => undefined,
    waitForFirstSync: async () => undefined,
    refreshQueries: async () => undefined,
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

async function mountPermissions(
  time: HarnessClockBundle,
  ledger: readonly Row[] = []
): Promise<ReturnType<typeof usePermissions>> {
  const stored: Record<string, string> = {
    lastLocalAccountId: ME,
    sessionToken: 'session-token',
  };
  const storage = new SecureStorageStore({
    getItem: async (key: string) => stored[key] ?? null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  const mutationClient: MutationClient = {
    query: async (q) => rowsFor(q.sql),
    drain: async () => undefined,
    mutate: async () => ({ ok: true, mutationId: 'm-1' }),
  };

  let api: ReturnType<typeof usePermissions> | undefined;
  function Probe() {
    const permissions = usePermissions();
    api = permissions;
    return (
      <Observation testId="rated-puzzles-left">
        {String(permissions.remaining(ACTION.puzzleRatedSolve))}
      </Observation>
    );
  }

  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SecureStorageStoreProvider value={storage}>
        <AuthClientProvider port={fakeAuthPort()}>
          <IdProvider createId={() => 'id-1'} random={() => 0.5}>
            <MutationClientContext value={mutationClient}>
              <SyncEngineProvider value={fakeSyncEngine(STALE_SYNC_MS, ledger)}>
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
  return api;
}

test('usePermissions.consume passes lastSyncedAtMs so offline grace expiry matches useAccessFacts', async () => {
  const api = await mountPermissions(createHarnessClock({ startMs: NOW_MS }));
  const canDecision = api.can(ACTION.puzzleRatedSolve);
  const consumeDecision = await api.consume(ACTION.puzzleRatedSolve, 'k-1');
  expect(canDecision.limit).toBe(2);
  expect(consumeDecision.limit).toBe(2);
});

// regression: daily-counts-stand-still-at-midnight
test('the daily count on an open screen starts again at midnight UTC', async () => {
  const time = createHarnessClock({ startMs: NOW_MS });
  await mountPermissions(time, [
    {
      quota: ACTION.puzzleRatedSolve,
      amount: 2,
      consumed_at: new Date(NOW_MS).toISOString(),
    },
  ]);
  const left = screen.getByTestId('rated-puzzles-left');
  time.clock.set(Date.parse('2026-12-19T23:59:59.999Z'));
  flush();
  expect(left.textContent).toBe('0');
  time.clock.advance(1);
  flush();
  expect(left.textContent).toBe('2');
});
