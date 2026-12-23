import { afterEach, expect, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import { HostingAccount } from '@libs/spaces-client-ts/hosting-invite';
import { Handles } from '@libs/test-ids-shared-ts/handles';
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
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { Journey } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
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

const PLUS: readonly Row[] = [
  {
    status: 'active',
    current_period_end: '2999-01-01T00:00:00.000Z',
    cancel_at_period_end: 0,
    confirmed_at: '2026-12-19T03:00:00.000Z',
  },
];

function rowsFor(sql: string, subscription: readonly Row[]): readonly Row[] {
  if (sql.includes('FROM client_config')) return BILLING_ON;
  if (sql.includes('FROM billing_subscriptions')) return subscription;
  if (sql.includes('COUNT(*) AS hosted')) return [{ hosted: SPACES.length }];
  if (sql.includes('FROM spaces')) return SPACES;
  return [];
}

function localDatabase(subscription: readonly Row[]) {
  let subscriptionAnswered = false;
  const listeners = new Set<() => void>();
  const stopped: unknown[] = [];
  const engine = syncEngineDouble({
    watch: watchRows((query) => {
      const slow = query.sql.includes('FROM billing_subscriptions');
      return {
        rows: () =>
          slow && !subscriptionAnswered ? [] : rowsFor(query.sql, subscription),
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
  const mutate: MutationClient['mutate'] = (_mutation, args) => {
    stopped.push(args);
    return Promise.resolve({ ok: true, mutationId: `m-${stopped.length}` });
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

function mount(db: ReturnType<typeof localDatabase>) {
  const time = createHarnessClock();
  const stored: Record<string, string> = {
    [LAST_LOCAL_ACCOUNT_ID_KEY]: ME,
    [SESSION_TOKEN_KEY]: 'session-token',
  };
  const storage = new SecureStorageStore({
    getItem: (key: string) =>
      new Promise((resolve) => {
        resolve(stored[key] ?? null);
      }),
    setItem: () => Promise.resolve(undefined),
    deleteItem: () => Promise.resolve(undefined),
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

// regression: plus-member-denied-hosting-on-boot
test('a Plus member who hosts spaces on two devices is not refused, nor has a space ended, before their membership has loaded', async () => {
  const db = localDatabase(PLUS);
  mount(db);
  await settle();
  expect(db.stopped).toEqual([]);
  expect(hostingLimit()).toHaveLength(0);

  db.answerSubscription();
  await settle();
  expect(db.stopped).toEqual([]);
  expect(hostingLimit()).toHaveLength(0);
});
