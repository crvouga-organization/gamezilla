import { ClockProvider } from '@platform/clock-client/solid';
import { createSteadyRenderEffect } from '@platform/clock-client/steady';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { TableDef } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { DecisionOutput } from '@platform/dmn-shared/evaluate';
import type { DecisionLayer } from '@platform/dmn-shared/registry';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import sql from '@platform/sql-shared/sql';
import type { LocalDomainSchema } from '@platform/sync-engine-client/local-schema-migrate';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import { MutationClientProvider } from '@platform/sync-engine-client/mutation-client-provider';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type {
  SyncEngine,
  WatchSubscription,
} from '@platform/sync-engine-client/sync-engine-port';
import { createInMemorySyncEngine } from '@platform/sync-engine-harness/in-memory-sync-engine';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import { IdProvider } from '@platform/uuid-client/solid';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import type { CaseInput } from '@product/permissions-shared/people';
import {
  CASE_NOW_MS,
  DEVICE_ID,
  personOf,
} from '@product/permissions-shared/people';
import type { ServerCase } from '@product/permissions-shared/server';
import type { AppPolicy } from '@product/permissions-shared/world';
import {
  mutationEnvFor,
  seedAccess,
  uniqueTables,
} from '@product/permissions-shared/world';
import type { JSX } from '@solidjs/web';
import { children, createComponent, createRoot } from 'solid-js';

type ClientProbe = () => DecisionOutput | Promise<DecisionOutput>;

export type ClientLayerOptions = {
  readonly tables: readonly TableDef[];
  readonly seed?: (c: ServerCase) => Promise<void>;
  readonly mutations?: MutationRegistry;
  readonly policy?: AppPolicy;
  readonly observes?: readonly string[];
  readonly probe: (input: CaseInput) => ClientProbe;
};

type Watches = { readonly all: WatchSubscription<unknown>[] };

function tracked(engine: SyncEngine, watches: Watches): SyncEngine {
  return {
    ...engine,
    watch: (query) => {
      const subscription = engine.watch(query);
      watches.all.push(subscription);
      return subscription;
    },
  };
}

async function openDevice(tables: readonly TableDef[]): Promise<SyncEngine> {
  const all = uniqueTables([...AUTH_TABLES, ...tables]);
  const schema: LocalDomainSchema = {
    domainSchema: registerTables(all),
    cacheTableNames: all.map((table) => table.name),
  };
  const engine = await createInMemorySyncEngine({ schema });
  await migrateLocalSchema(engine.db, schema);
  return engine;
}

async function seedDevice(
  c: ServerCase,
  options: ClientLayerOptions
): Promise<void> {
  await seedAccess(c.db, {
    input: c.input,
    nowMs: c.nowMs,
    policy: options.policy,
  });
  await c.db.run(sql`
    INSERT INTO auth_users (id, is_anon, created_at, updated_at, deleted_at)
    VALUES (${c.env.actorId}, ${c.env.isAnon}, ${'2026-01-01T00:00:00.000Z'},
      ${'2026-01-01T00:00:00.000Z'}, ${null})
  `);
  await options.seed?.(c);
}

async function secureStorageFor(c: ServerCase) {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, c.env.actorId);
  await store.write(DEVICE_ID_KEY, DEVICE_ID);
  if (!c.env.isAnon) await store.write(SESSION_TOKEN_KEY, 'session-token');
  for (const key of [
    LAST_LOCAL_ACCOUNT_ID_KEY,
    DEVICE_ID_KEY,
    SESSION_TOKEN_KEY,
  ]) {
    await store.hydrate(key);
  }
  return store;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

async function loaded(watches: Watches): Promise<void> {
  for (let round = 0; round < 1_000; round += 1) {
    await flush();
    if (watches.all.every((watch) => watch.getHydrated())) {
      await flush();
      return;
    }
  }
  throw new Error('conformance: the device never finished loading its rows');
}

type Mounted = {
  readonly read: ClientProbe;
  readonly dispose: () => void;
};

function mount(
  c: ServerCase,
  device: {
    readonly engine: SyncEngine;
    readonly store: Awaited<ReturnType<typeof secureStorageFor>>;
    readonly options: ClientLayerOptions;
  }
): Mounted {
  const { clock, timers } = createHarnessClock({ startMs: c.nowMs });
  const ids = createHarnessIds(20_260_919);
  let read: ClientProbe | null = null;
  const probe = (): JSX.Element => {
    read = device.options.probe(c.input);
    return null;
  };
  const dispose = createRoot((disposeRoot) => {
    const rendered = children(() =>
      createComponent(SecureStorageStoreProvider, {
        value: device.store,
        get children() {
          return createComponent(SyncEngineProvider, {
            value: device.engine,
            get children() {
              return createComponent(ClockProvider, {
                clock,
                timers,
                get children() {
                  return createComponent(IdProvider, {
                    createId: ids.createId,
                    random: ids.random,
                    get children() {
                      return createComponent(MutationClientProvider, {
                        registry: device.options.mutations ?? {},
                        env: c.env,
                        ids: { clientId: 'conformance-client' },
                        createId: ids.createId,
                        get children() {
                          return createComponent(AuthClientProvider, {
                            port: caseAuthClient(c),
                            get children() {
                              return createComponent(probe, {});
                            },
                          });
                        },
                      });
                    },
                  });
                },
              });
            },
          });
        },
      })
    );
    createSteadyRenderEffect(rendered, () => undefined);
    return disposeRoot;
  });
  if (read === null) throw new Error('conformance: the probe never mounted');
  return { read, dispose };
}

async function answerCase(
  options: ClientLayerOptions,
  input: CaseInput
): Promise<DecisionOutput> {
  const watches: Watches = { all: [] };
  const engine = await openDevice(options.tables);
  const c: ServerCase = {
    db: engine.db,
    env: mutationEnvFor(personOf(input), CASE_NOW_MS),
    input,
    nowMs: CASE_NOW_MS,
    guard: authorizeAppMutation,
  };
  try {
    await seedDevice(c, options);
    const store = await secureStorageFor(c);
    const mounted = mount(c, {
      engine: tracked(engine, watches),
      store,
      options,
    });
    try {
      await loaded(watches);
      return await mounted.read();
    } finally {
      mounted.dispose();
    }
  } finally {
    await engine.disconnect();
  }
}

export function clientGatingLayer(options: ClientLayerOptions): DecisionLayer {
  return {
    observes: options.observes ?? ['answer'],
    decide: (input) => answerCase(options, input),
  };
}

function caseAuthClient(c: ServerCase): AuthClientPort {
  const outsideFixture = () =>
    Promise.reject(new Error('Auth flows are outside this decision fixture'));
  const snapshot = {
    isHydrated: true,
    error: null,
    session: c.env.isAnon
      ? null
      : {
          externalUserId: c.env.actorId,
          accountId: c.env.accountId,
          email: null,
          expiresAt: null,
          authenticatedAt: new Date(c.nowMs),
        },
  };
  return {
    provider: 'conformance',
    session: {
      getSnapshot: () => snapshot,
      subscribe: () => () => {},
      refresh: outsideFixture,
    },
    signIn: outsideFixture,
    requestEmailLink: outsideFixture,
    signInWithEmailLink: outsideFixture,
    signOut: outsideFixture,
    signOutEverywhere: outsideFixture,
    listIdentities: outsideFixture,
    prepareLink: outsideFixture,
    linkProvider: outsideFixture,
    unlinkProvider: outsideFixture,
    createSeparateAccount: outsideFixture,
    getFreshToken: outsideFixture,
  };
}
