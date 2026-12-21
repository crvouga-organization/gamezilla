import { afterEach, expect, test } from 'bun:test';
import { LocalDbReadyProvider } from '@libs/app-env-client-ts/local-db-ready-context';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { AuthModalsProviderCore } from '@libs/auth-client-ts/auth-modals-context';
import { ConfigServiceProvider } from '@libs/auth-client-ts/config-service-context';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import { isActiveGameRoute } from '@libs/spaces-client-ts/hosting-collapse';
import {
  HostingAccount,
  useHostingInvite,
} from '@libs/spaces-client-ts/hosting-invite';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import { AUTH_SESSION_INITIAL } from '@pkgs/auth-root-shared-ts/auth-session-state';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { LoggerProvider } from '@pkgs/logger-client-ts/solid';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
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
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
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

function rowsFor(querySql: string): readonly Row[] {
  if (querySql.includes('FROM client_config')) return BILLING_ON;
  if (querySql.includes('FROM billing_subscriptions')) return [];
  if (querySql.includes('COUNT(*) AS hosted'))
    return [{ hosted: SPACES.length }];
  if (querySql.includes('FROM spaces')) return SPACES;
  return [];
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

function makeDb() {
  const stopped: unknown[] = [];
  const engine = syncEngineDouble({
    watch: watchRows((query) => ({
      rows: () => rowsFor(query.sql),
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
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
  const mutationClient: MutationClient = {
    query: () => Promise.reject(new Error('not used')),
    drain: () => Promise.resolve(),
    mutate: async (_mutation, args) => {
      stopped.push(args);
      return { ok: true, mutationId: `m-${stopped.length}` };
    },
  };
  return { engine, mutationClient, stopped };
}

function makeStorage() {
  const stored: Record<string, string> = {
    [LAST_LOCAL_ACCOUNT_ID_KEY]: ME,
    [SESSION_TOKEN_KEY]: 'session-token',
  };
  return new SecureStorageStore({
    getItem: async (key: string) => stored[key] ?? null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
}

function renderHostingTree(args: {
  readonly kv: KvImplInMemory;
  readonly db: ReturnType<typeof makeDb>;
  readonly Router: ReturnType<typeof createRouter>;
  readonly onInvite: (api: ReturnType<typeof useHostingInvite>) => void;
  readonly localDbReady?: (() => boolean) | undefined;
}) {
  const time = createHarnessClock({ startMs: NOW_MS });
  function Probe() {
    args.onInvite(useHostingInvite());
    return null;
  }
  return renderWithI18n(() => (
    <TaskContext>
      <ClockProvider clock={time.clock} timers={time.timers}>
        <KvProvider value={args.kv}>
          <SecureStorageStoreProvider value={makeStorage()}>
            <AuthClientProvider port={fakeAuthPort()}>
              <IdProvider createId={() => 'id-1'} random={() => 0.5}>
                <MutationClientContext value={args.db.mutationClient}>
                  <SyncEngineProvider value={args.db.engine}>
                    <LoggerProvider value={createNoopLogger()}>
                      <ConfigServiceProvider value={{ getApiUrl: () => '' }}>
                        <AuthModalsProviderCore
                          signInModal={() => null}
                          signOutModal={() => null}
                        >
                          <args.Router>
                            {(page) => (
                              <Journey history="local">
                                <LocalDbReadyProvider
                                  value={args.localDbReady ?? (() => true)}
                                >
                                  <HostingAccount>
                                    <Probe />
                                    {page.children}
                                  </HostingAccount>
                                </LocalDbReadyProvider>
                              </Journey>
                            )}
                          </args.Router>
                        </AuthModalsProviderCore>
                      </ConfigServiceProvider>
                    </LoggerProvider>
                  </SyncEngineProvider>
                </MutationClientContext>
              </IdProvider>
            </AuthClientProvider>
          </SecureStorageStoreProvider>
        </KvProvider>
      </ClockProvider>
    </TaskContext>
  ));
}

function mountHosting(args: {
  readonly kv: KvImplInMemory;
  readonly initialPath?: string;
  readonly localDbReady?: (() => boolean) | undefined;
}) {
  const db = makeDb();
  const history = memoryHistory();
  if (args.initialPath !== undefined) history.set({ value: args.initialPath });
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: () => null },
      { path: '/space/:id', component: () => null },
    ],
  });
  let inviteApi: ReturnType<typeof useHostingInvite> | undefined;
  const view = renderHostingTree({
    kv: args.kv,
    db,
    Router,
    localDbReady: args.localDbReady,
    onInvite: (api) => {
      inviteApi = api;
    },
  });
  return {
    db,
    history,
    unmount: view.unmount,
    invite: () => {
      if (inviteApi === undefined)
        throw new Error('invite probe did not mount');
      return inviteApi;
    },
  };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 80; turn += 1) {
    await Promise.resolve();
    flush();
  }
}

test('isActiveGameRoute recognizes active game routes and space game params', () => {
  expect(isActiveGameRoute('/play/stub-game')).toBe(true);
  expect(isActiveGameRoute('/game/123')).toBe(true);
  expect(isActiveGameRoute('/games/stub-game/123')).toBe(true);
  expect(isActiveGameRoute('/match/abc')).toBe(true);
  expect(isActiveGameRoute('/daily-game/multiplayer')).toBe(true);
  expect(isActiveGameRoute('/space/s1', 'stub-game')).toBe(true);
  expect(isActiveGameRoute('/space/s1', ['stub-game'])).toBe(true);

  expect(isActiveGameRoute('/')).toBe(false);
  expect(isActiveGameRoute('/profile')).toBe(false);
  expect(isActiveGameRoute('/space/s1')).toBe(false);
  expect(isActiveGameRoute('/space/s1', '')).toBe(false);
});

test('HostingCollapse defers collapse and denial modal while on an active game route', async () => {
  const mounted = mountHosting({
    kv: new KvImplInMemory(),
    initialPath: '/space/second-space?game=stub-game',
  });
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spacesHostedProbe).textContent).toContain(
      'second-space'
    )
  );
  await settle();
  expect(mounted.db.stopped).toEqual([]);
  expect(screen.queryAllByTestId(Handles.spacesHostingLimit)).toHaveLength(0);

  mounted.history.set({ value: '/' });
  await waitFor(() => {
    expect(mounted.db.stopped).toEqual([{ spaceId: 'second-space' }]);
    expect(
      screen.queryAllByTestId(Handles.spacesHostingLimit).length
    ).toBeGreaterThan(0);
  });
});

test('HostingAccount persists dismissal in KV across reloads while honoring explicit offer', async () => {
  const kv = new KvImplInMemory();
  const decision: Decision = {
    allowed: false,
    reason: 'limit_reached',
    limit: 1,
    remaining: 0,
    unlockRef: 'space.host#limit_reached',
    policyVersion: 'v1',
  };

  const first = mountHosting({ kv });
  await waitFor(() =>
    expect(
      screen.queryAllByTestId(Handles.spacesHostingLimit).length
    ).toBeGreaterThan(0)
  );

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() =>
    expect(screen.queryAllByTestId(Handles.spacesHostingLimit)).toHaveLength(0)
  );
  first.unmount();

  const reloaded = mountHosting({ kv });
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spacesHostedProbe).textContent).toContain(
      'second-space'
    )
  );
  await settle();
  expect(screen.queryAllByTestId(Handles.spacesHostingLimit)).toHaveLength(0);

  reloaded.invite().offer(decision);
  await waitFor(() =>
    expect(
      screen.queryAllByTestId(Handles.spacesHostingLimit).length
    ).toBeGreaterThan(0)
  );
});

test('HostingAccount defers HostingCollapse until the local database is ready', async () => {
  const [dbReady, setDbReady] = createSignal(false);
  const mounted = mountHosting({
    kv: new KvImplInMemory(),
    localDbReady: dbReady,
  });
  await settle();
  expect(screen.queryByTestId(Handles.spacesHostedProbe)).toBeNull();
  expect(mounted.db.stopped).toEqual([]);

  setDbReady(true);
  flush();
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spacesHostedProbe).textContent).toContain(
      'second-space'
    )
  );
});
