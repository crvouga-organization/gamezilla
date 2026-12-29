import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { Decision } from '@platform/policy-shared/decision';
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
import { LocalDbReadyProvider } from '@product/app-env-client/local-db-ready-context';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { AuthModalsProviderCore } from '@product/auth-client/auth-modals-context';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { isActiveGameRoute } from '@product/spaces-client/hosting-collapse';
import {
  HostingAccount,
  useHostingInvite,
} from '@product/spaces-client/hosting-invite';
import { Handles } from '@product/test-ids-shared/handles';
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

function rowsFor(querySql: string, spaces: readonly Row[]): readonly Row[] {
  if (querySql.includes('FROM client_config')) return BILLING_ON;
  if (querySql.includes('FROM billing_subscriptions')) return [];
  if (querySql.includes('COUNT(*) AS hosted'))
    return [{ hosted: spaces.length }];
  if (querySql.includes('FROM spaces')) return spaces;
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

function makeDb(startSpaces: readonly Row[]) {
  const stopped: unknown[] = [];
  let spaces = startSpaces;
  const listeners = new Set<() => void>();
  const engine = syncEngineDouble({
    watch: watchRows((query) => ({
      rows: () => rowsFor(query.sql, spaces),
      hydrated: () => true,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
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
  const holdSpaces = (next: readonly Row[]): void => {
    spaces = next;
    for (const listener of listeners) listener();
    flush();
  };
  return { engine, mutationClient, stopped, holdSpaces };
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
  readonly spaces?: readonly Row[];
}) {
  const db = makeDb(args.spaces ?? SPACES);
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

const MADE_HERE_OFFLINE: Row = { id: 'made-here', host_id: 'phone' };
const MADE_ELSEWHERE: Row = { id: 'made-elsewhere', host_id: 'laptop' };

function mountWithUnprovenSpace() {
  return mountHosting({
    kv: new KvImplInMemory(),
    spaces: [{ ...MADE_HERE_OFFLINE, awaits_server: 1 }, MADE_ELSEWHERE],
  });
}

async function loadStopSpace(): Promise<void> {
  await import('@product/spaces-shared/stop-space-mutation');
  await settle();
}

// regression: offline-space-ends-the-other-device-space
test('a space started here without a connection ends no other space before the server has accepted it', async () => {
  const mounted = mountWithUnprovenSpace();
  await loadStopSpace();
  expect(mounted.db.stopped).toEqual([]);
  expect(screen.queryAllByTestId(Handles.spacesHostingLimit)).toHaveLength(0);

  mounted.db.holdSpaces([MADE_ELSEWHERE]);
  await settle();
  expect(mounted.db.stopped).toEqual([]);
});

test('the later space ends once the server has accepted the one started here', async () => {
  const mounted = mountWithUnprovenSpace();
  await loadStopSpace();
  mounted.db.holdSpaces([
    { ...MADE_HERE_OFFLINE, awaits_server: 0 },
    MADE_ELSEWHERE,
  ]);
  await waitFor(() =>
    expect(mounted.db.stopped).toEqual([{ spaceId: 'made-elsewhere' }])
  );
});
