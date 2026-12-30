import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { Journey } from '@platform/ui-semantic-client/semantic-page';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import { HostingAccount } from '@product/spaces-client/hosting-invite';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { syncEngineDouble, watchRows } from './sync-engine-double';

afterEach(cleanup);

const ME = '0b8f6c52-6a0b-4d9e-9c3e-2f1f5d0a7c11';
const NOW_MS = Date.parse('2026-12-19T03:45:00.000Z');

type Row = Record<string, unknown>;

const SPACES: readonly Row[] = [
  { id: 'first-space', host_id: 'laptop' },
  { id: 'second-space', host_id: 'phone' },
];

const BILLING_ON: readonly Row[] = [
  { id: 'billing_enabled', value: 'true', deleted_at: null },
];

const LIMITED: readonly Row[] = [
  ...BILLING_ON,
  {
    id: 'permission_policy',
    value: JSON.stringify(
      buildPermissionPolicy({
        usageLimits: { hostedSpaces: { guest: 1, account: 1 } },
      })
    ),
    deleted_at: null,
  },
];

const ENTITLED: readonly Row[] = [
  {
    status: 'active',
    current_period_end: '2999-01-01T00:00:00.000Z',
    cancel_at_period_end: 0,
    confirmed_at: '2026-12-19T03:00:00.000Z',
  },
];

function rowsFor(
  sql: string,
  subscription: readonly Row[],
  config: readonly Row[]
): readonly Row[] {
  if (sql.includes('FROM client_config')) return config;
  if (sql.includes('FROM billing_subscriptions')) return subscription;
  if (sql.includes('COUNT(*) AS hosted')) return [{ hosted: SPACES.length }];
  if (sql.includes('FROM spaces')) return SPACES;
  return [];
}

function localDatabase(subscription: readonly Row[], config: readonly Row[]) {
  let subscriptionAnswered = false;
  const listeners = new Set<() => void>();
  const stopped: unknown[] = [];
  const engine = syncEngineDouble({
    watch: watchRows((query) => {
      const slow = query.sql.includes('FROM billing_subscriptions');
      return {
        rows: () =>
          slow && !subscriptionAnswered
            ? []
            : rowsFor(query.sql, subscription, config),
        hydrated: () => !slow || subscriptionAnswered,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    }),
    unheardRefusals: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        hasEverSynced: true,
        online: true,
        lastSyncedAtMs: NOW_MS,
      }),
      subscribe: () => () => undefined,
    },
  });
  const mutate: MutationClient['mutate'] = async (_mutation, args) => {
    stopped.push(args);
    return { ok: true, mutationId: `m-${stopped.length}` };
  };
  const mutationClient: MutationClient = {
    query: () => Promise.reject(new Error('not used')),
    drain: () => Promise.resolve(),
    mutate,
  };
  return {
    engine,
    mutationClient,
    stopped,
    answerSubscription: (): void => {
      subscriptionAnswered = true;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function fakeAuthPort(): AuthClientPort {
  const unused = (): never => {
    throw new Error('auth is not used by this test');
  };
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

function mount(db: ReturnType<typeof localDatabase>) {
  const time = createHarnessClock();
  const stored: Record<string, string> = {
    [LAST_LOCAL_ACCOUNT_ID_KEY]: ME,
    [SESSION_TOKEN_KEY]: 'session-token',
  };
  const storage = new SecureStorageStore({
    getItem: async (key: string) => stored[key] ?? null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  const Router = createRouter({
    history: memoryHistory(),
    routes: [{ path: '/', component: () => null }],
  });
  renderWithI18n(() => (
    <TaskContext>
      <ClockProvider clock={time.clock} timers={time.timers}>
        <SecureStorageStoreProvider value={storage}>
          <AuthClientProvider port={fakeAuthPort()}>
            <IdProvider createId={() => 'id-1'} random={() => 0.5}>
              <MutationClientContext value={db.mutationClient}>
                <SyncEngineProvider value={db.engine}>
                  <Router>
                    {(page) => (
                      <Journey history="local">
                        <HostingAccount>{page.children}</HostingAccount>
                      </Journey>
                    )}
                  </Router>
                </SyncEngineProvider>
              </MutationClientContext>
            </IdProvider>
          </AuthClientProvider>
        </SecureStorageStoreProvider>
      </ClockProvider>
    </TaskContext>
  ));
}

const hostingLimit = () => screen.queryAllByTestId(Handles.spacesHostingLimit);

async function settle(): Promise<void> {
  for (let turn = 0; turn < 200; turn++) {
    await Promise.resolve();
    flush();
  }
}

// regression: subscriber-denied-hosting-on-boot
test('a subscriber who hosts spaces on two devices is not refused, nor has a space ended, before their subscription has loaded', async () => {
  const db = localDatabase(ENTITLED, LIMITED);
  mount(db);
  await settle();
  expect(db.stopped).toEqual([]);
  expect(hostingLimit()).toHaveLength(0);

  db.answerSubscription();
  await settle();
  expect(db.stopped).toEqual([]);
  expect(hostingLimit()).toHaveLength(0);
});

test('the default policy keeps both spaces after an account without a subscription loads', async () => {
  const db = localDatabase([], BILLING_ON);
  mount(db);
  await settle();
  db.answerSubscription();
  await settle();
  expect(db.stopped).toEqual([]);
  expect(hostingLimit()).toHaveLength(0);
});

test('a lower configured limit leaves existing spaces open on both devices', async () => {
  const db = localDatabase([], LIMITED);
  mount(db);
  await settle();
  expect(db.stopped).toEqual([]);
  expect(hostingLimit()).toHaveLength(0);
  db.answerSubscription();
  await settle();
  expect(db.stopped).toEqual([]);
  expect(hostingLimit()).toHaveLength(0);
});
