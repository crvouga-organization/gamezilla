// @io-wall-ok timers
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import {
  createInMemoryPage,
  type InMemoryPage,
} from '@platform/browser-shared/in-memory-page-lifecycle';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import { createInMemoryAuthClientStorage } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { createFaultInjectingSqlClient } from '@platform/sql-client-shared/fault-injecting-sql-client';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { STORAGE_FAULTS } from '@platform/sql-client-shared/storage-faults';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { Observation } from '@platform/ui-evidence-client/testing';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import type { AppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { composeSubs } from '@product/app-module-shared/compose';
import { AppCompositionProvider } from '@product/app-root-client/app-subs-context';
import { BOOT_STUCK_MESSAGE } from '@product/app-root-client/boot-error-screen';
import { LocalIdentityProvider } from '@product/app-root-client/identity-context';
import { useSyncEngineBootViews } from '@product/app-root-client/use-sync-engine-boot-views';
import { createAppBearerTokenStore } from '@product/app-root-shared/auth-client-storage';
import {
  TEST_LOCAL_SQL_GLOBAL,
  type TestLocalSql,
} from '@product/app-root-shared/test-local-sql';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { render } from '@solidjs/testing-library';
import { clientEnvDouble } from './client-env-double';
import { STORAGE_FAULT_NAMES } from './storage-fault-names';

type BootState = 'loading' | 'ready' | 'error' | 'stuck';

const UNREADABLE_DATA: readonly (keyof typeof STORAGE_FAULTS)[] = [
  'corrupt',
  'notADatabase',
];

const opened: SqlClient[] = [];

afterEach(async () => {
  for (const client of opened.splice(0).reverse()) await client.disconnect();
});

async function openEmulates(): Promise<SqlClient> {
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  opened.push(client);
  return client;
}

const app = composeSubs([]);

function Probe(props: {
  readonly tab: InMemoryPage;
  readonly onState: (state: BootState) => void;
  readonly onStuckError?: ((error: Error) => void) | undefined;
}) {
  const views = useSyncEngineBootViews({
    userId: () => 'alice',
    page: props.tab.page,
  });
  const state = (): BootState => {
    if (views.bootError() !== null) return 'error';
    const stuck = views.stuckError();
    if (stuck !== null) {
      props.onStuckError?.(stuck);
      return 'stuck';
    }
    if (views.ready() !== null) return 'ready';
    return 'loading';
  };
  return (
    <Observation
      subject="lifecycle"
      state={(() => {
        props.onState(state());
        return state();
      })()}
    />
  );
}

type Boot = {
  readonly tab: InMemoryPage;
  readonly state: () => BootState;
  readonly stuckError: () => Error | null;
  readonly clock: ReturnType<typeof createHarnessClock>;
  readonly unmount: () => void;
};

type BootOptions = {
  readonly openSqlClient: ClientEnv['openSqlClient'];
  readonly loadApp?: () => Promise<typeof app>;
  readonly pool?: (real: AppSyncEnginePool) => AppSyncEnginePool;
  readonly freshToken?: AuthClientPort['getFreshToken'];
  readonly sessionToken?: string;
};

async function savedDeviceStorage(
  sessionToken: string | undefined
): Promise<ClientEnv['secureStorage']> {
  const storage = createInMemorySecureStorage();
  await storage.setItem(LAST_LOCAL_ACCOUNT_ID_KEY, 'alice');
  await storage.setItem(DEVICE_ID_KEY, 'device-1');
  if (sessionToken !== undefined) {
    await storage.setItem(SESSION_TOKEN_KEY, sessionToken);
  }
  return createSecureStorageStore(storage);
}

function bootEnv(
  clock: ReturnType<typeof createHarnessClock>,
  store: ClientEnv['secureStorage'],
  openSqlClient: ClientEnv['openSqlClient']
): ClientEnv {
  let ids = 0;
  return clientEnvDouble({
    clock: clock.clock,
    timers: clock.timers,
    createId: () => `id-${++ids}`,
    server: () =>
      Promise.resolve(
        new Response(JSON.stringify({ responses: [] }), {
          headers: { 'content-type': 'application/json' },
        })
      ),
    openSqlClient,
    secureStorage: store,
  });
}

function bootAuthPort(
  env: ClientEnv,
  freshToken: AuthClientPort['getFreshToken'] | undefined
): AuthClientPort {
  const port = createInhouseAuthClient({
    baseURL: env.serverUrl,
    clock: env.clock,
    timers: env.timers,
    fetch: env.server,
    bearerStore: createAppBearerTokenStore(createInMemoryAuthClientStorage()),
    callbackUrl: `${env.serverUrl}/sso-callback`,
  });
  if (freshToken !== undefined) port.getFreshToken = freshToken;
  return port;
}

function renderBoot(args: {
  readonly env: ClientEnv;
  readonly pool: AppSyncEnginePool;
  readonly store: ClientEnv['secureStorage'];
  readonly port: AuthClientPort;
  readonly loadApp: () => Promise<typeof app>;
  readonly tab: InMemoryPage;
  readonly onState: (state: BootState) => void;
  readonly onStuckError?: ((error: Error) => void) | undefined;
}) {
  return render(() => (
    <LoggerProvider value={createNoopLogger()}>
      <ClientEnvProvider env={args.env} syncEnginePool={args.pool}>
        <AppCompositionProvider
          value={{
            clients: composeSubClients([]),
            loadApp: args.loadApp,
          }}
        >
          <SecureStorageStoreProvider value={args.store}>
            <AuthClientProvider port={args.port}>
              <LocalIdentityProvider>
                <Probe
                  tab={args.tab}
                  onState={args.onState}
                  onStuckError={args.onStuckError}
                />
              </LocalIdentityProvider>
            </AuthClientProvider>
          </SecureStorageStoreProvider>
        </AppCompositionProvider>
      </ClientEnvProvider>
    </LoggerProvider>
  ));
}

async function boot(options: BootOptions): Promise<Boot> {
  const clock = createHarnessClock();
  const store = await savedDeviceStorage(options.sessionToken);
  const env = bootEnv(clock, store, options.openSqlClient);
  const port = bootAuthPort(env, options.freshToken);
  const real = createAppSyncEnginePool({
    loadMutations: () => app.mutations(),
  });
  const pool = options.pool?.(real) ?? real;
  let latest: BootState = 'loading';
  let latestStuck: Error | null = null;
  const tab = createInMemoryPage();
  const view = renderBoot({
    env,
    tab,
    pool,
    store,
    port,
    loadApp: options.loadApp ?? (() => Promise.resolve(app)),
    onState: (state) => {
      latest = state;
    },
    onStuckError: (error) => {
      latestStuck = error;
    },
  });
  return {
    tab,
    state: () => latest,
    stuckError: () => latestStuck,
    clock,
    unmount: view.unmount,
  };
}

async function until(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 400 && !done(); turn += 1) await Bun.sleep(0);
}

const MATCH_ID = '75e5838e-216c-4d18-bb14-c7a8cb948be3';

async function openMatchResults(
  revision: number,
  outcome: string
): Promise<SqlClient> {
  const db = await openEmulates();
  await db.run(
    sql`CREATE TABLE match_results (id TEXT PRIMARY KEY, revision INTEGER, outcome TEXT)`
  );
  await db.run(
    sql`INSERT INTO match_results VALUES (${MATCH_ID}, ${revision}, ${outcome})`
  );
  return db;
}

function readMatchResults(): Promise<string> {
  const hook: TestLocalSql = Reflect.get(globalThis, TEST_LOCAL_SQL_GLOBAL);
  const query = sql`SELECT revision, outcome FROM match_results WHERE id = ${MATCH_ID}`;
  return hook.query(query.strings, query.values);
}

describe('booting the app', () => {
  // regression: superseded-boot-exposes-stale-device-board
  test('a late database open cannot replace the recorded winner on the active device', async () => {
    const hooks = process.env['VITE_TEST_HOOKS'];
    process.env['VITE_TEST_HOOKS'] = '1';
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const finished = Promise.withResolvers<void>();
    const retired = await boot({
      openSqlClient: () => openMatchResults(0, 'ongoing'),
      pool: (real) => ({
        ...real,
        getOrCreate: async (args) => {
          const engine = await real.getOrCreate(args);
          started.resolve();
          await release.promise;
          finished.resolve();
          return engine;
        },
      }),
    });
    await started.promise;
    retired.unmount();
    const active = await boot({
      openSqlClient: () => openMatchResults(8, 'black'),
    });
    try {
      await until(() => active.state() === 'ready');
      expect(JSON.parse(await readMatchResults())).toEqual([
        { revision: 8, outcome: 'black' },
      ]);
      release.resolve();
      await finished.promise;
      await Bun.sleep(0);
      expect(JSON.parse(await readMatchResults())).toEqual([
        { revision: 8, outcome: 'black' },
      ]);
    } finally {
      release.resolve();
      active.unmount();
      if (hooks === undefined) delete process.env['VITE_TEST_HOOKS'];
      else process.env['VITE_TEST_HOOKS'] = hooks;
    }
  });
});

describe('booting with a saved session', () => {
  test('a rejected bearer exposes the auth port’s ordinary and forced token refresh', async () => {
    const refreshes: unknown[] = [];
    let refresh: AuthClientPort['getFreshToken'] | undefined;
    const b = await boot({
      openSqlClient: openEmulates,
      sessionToken: 'bound-account-session',
      freshToken: async (options) => {
        refreshes.push(options);
        return 'provider-session-not-yet-bound';
      },
      pool: (real) => ({
        ...real,
        getOrCreate: (args) => {
          refresh = args.getFreshAuthToken;
          return real.getOrCreate(args);
        },
      }),
    });
    try {
      await until(() => b.state() === 'ready');
      expect(b.state()).toBe('ready');
      expect(await refresh?.()).toBe('provider-session-not-yet-bound');
      expect(refreshes).toEqual([undefined]);
      expect(await refresh?.({ skipCache: true })).toBe(
        'provider-session-not-yet-bound'
      );
      expect(refreshes).toEqual([undefined, { skipCache: true }]);
    } finally {
      b.unmount();
    }
  });

  test('opens on a healthy database', async () => {
    const b = await boot({ openSqlClient: openEmulates });
    await until(() => b.state() === 'ready');
    expect(b.state()).toBe('ready');
    b.unmount();
  });

  // regression: local-sqlite-failure-stops-boot
  test('shows recovery when the durable database cannot be opened', async () => {
    const b = await boot({
      openSqlClient: () => Promise.reject(new Error('no worker could start')),
    });
    await until(() => b.state() === 'error');
    expect(b.state()).toBe('error');
    b.unmount();
  });
});

describe('booting slower than the startup limit', () => {
  test('names the stuck error so an automatic crash report does not say only Application failure', async () => {
    const opening = Promise.withResolvers<SqlClient>();
    const b = await boot({ openSqlClient: () => opening.promise });
    try {
      b.clock.clock.advance(30_000);
      await until(() => b.state() === 'stuck');
      expect(b.stuckError()?.name).toBe('BootStuckError');
      expect(b.stuckError()?.message).toBe(BOOT_STUCK_MESSAGE);
    } finally {
      b.unmount();
    }
  });

  test('replaces the startup error once the database opens', async () => {
    const opening = Promise.withResolvers<SqlClient>();
    let asked = false;
    const b = await boot({
      openSqlClient: () => {
        asked = true;
        return opening.promise;
      },
    });
    try {
      await until(() => asked);
      b.clock.clock.advance(30_000);
      await until(() => b.state() === 'stuck');
      expect(b.state()).toBe('stuck');
      opening.resolve(await openEmulates());
      await until(() => b.state() === 'ready');
      expect(b.state()).toBe('ready');
    } finally {
      b.unmount();
    }
  });
});

describe('booting with a damaged database', () => {
  test.each(UNREADABLE_DATA)(
    'opens when the durable database can no longer be read (%s)',
    async (name) => {
      const b = await boot({
        openSqlClient: async () => {
          const faulty = createFaultInjectingSqlClient(await openEmulates());
          faulty.breakWith(STORAGE_FAULTS[name]);
          return faulty.client;
        },
      });
      await until(() => b.state() === 'ready');
      expect(b.state()).toBe('ready');
      b.unmount();
    }
  );

  test.each(
    STORAGE_FAULT_NAMES.filter((name) => !UNREADABLE_DATA.includes(name))
  )(
    'shows recovery when the durable database is dead on arrival (%s)',
    async (name) => {
      const b = await boot({
        openSqlClient: async () => {
          const faulty = createFaultInjectingSqlClient(await openEmulates());
          faulty.breakWith(STORAGE_FAULTS[name]);
          return faulty.client;
        },
      });
      await until(() => {
        b.clock.clock.advance(50);
        return b.state() === 'error';
      });
      expect(b.state()).toBe('error');
      b.unmount();
    }
  );
});

describe('booting with background sync', () => {
  // regression: local-sqlite-boot-connect-failure
  test('opens when the engine fails to start syncing', async () => {
    const b = await boot({
      openSqlClient: openEmulates,
      pool: (real) => ({
        ...real,
        getOrCreate: async (args) => ({
          ...(await real.getOrCreate(args)),
          connect: () => Promise.reject(new Error('push could not attach')),
        }),
      }),
    });
    await until(() => b.state() === 'ready');
    expect(b.state()).toBe('ready');
    b.unmount();
  });

  // regression: boot-waits-for-background-sync
  test('opens while starting background sync remains pending', async () => {
    let connecting = false;
    const b = await boot({
      openSqlClient: openEmulates,
      pool: (real) => ({
        ...real,
        getOrCreate: async (args) => ({
          ...(await real.getOrCreate(args)),
          connect: () => {
            connecting = true;
            return new Promise<void>(() => undefined);
          },
        }),
      }),
    });
    await until(() => connecting);
    expect(connecting).toBe(true);
    await until(() => b.state() === 'ready');
    expect(b.state()).toBe('ready');
    b.clock.clock.advance(30_000);
    expect(b.state()).toBe('ready');
    b.unmount();
  });
});

describe('a page that the browser puts to sleep while it starts', () => {
  // regression: tab-frozen-while-starting-reports-a-crash
  test.each<{
    readonly name: string;
    readonly sleep: (tab: InMemoryPage) => void;
    readonly wake: (tab: InMemoryPage) => void;
  }>([
    {
      name: 'frozen',
      sleep: (tab) => tab.freeze(),
      wake: (tab) => tab.resume(),
    },
    {
      name: 'left',
      sleep: (tab) => tab.leave(true),
      wake: (tab) => tab.comeBack(true),
    },
  ])('starts over when it wakes ($name)', async ({ sleep, wake }) => {
    const reload = spyOn(globalThis.location, 'reload').mockReturnValue(
      undefined
    );
    const opening = Promise.withResolvers<SqlClient>();
    const b = await boot({ openSqlClient: () => opening.promise });
    try {
      sleep(b.tab);
      opening.reject(new Error('SQLite page released'));
      await until(() => b.state() !== 'loading');
      b.clock.clock.advance(30_000);
      await until(() => b.state() !== 'loading');
      expect(b.state()).toBe('loading');
      expect(reload).not.toHaveBeenCalled();
      wake(b.tab);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      b.unmount();
      reload.mockRestore();
    }
  });

  test('leaves a page alone that slept after it had started', async () => {
    const reload = spyOn(globalThis.location, 'reload').mockReturnValue(
      undefined
    );
    const b = await boot({ openSqlClient: openEmulates });
    try {
      await until(() => b.state() === 'ready');
      b.tab.freeze();
      b.tab.resume();
      expect(b.state()).toBe('ready');
      expect(reload).not.toHaveBeenCalled();
    } finally {
      b.unmount();
      reload.mockRestore();
    }
  });
});

describe('a boot that is not about the database', () => {
  test('names a module that cannot load', async () => {
    const b = await boot({
      openSqlClient: openEmulates,
      loadApp: () => Promise.reject(new Error('Failed to fetch module')),
    });
    await until(() => b.state() === 'error');
    expect(b.state()).toBe('error');
    b.unmount();
  });
});
