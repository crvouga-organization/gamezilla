import type { ClientEnv } from '@libs/app-env-client-ts/client-env';
import { createInMemoryClientPorts } from '@libs/app-root-client-ts/in-memory-client-ports';
import { inhouseAuthClientFactory } from '@libs/app-root-client-ts/wall-client-env';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import type { ServerHttp } from '@libs/sub-shared-ts/sync';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { createInMemoryPubSub } from '@pkgs/pubsub-root-shared-ts/in-memory';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';

type AppExampleHost = Pick<
  ClientEnv,
  'clock' | 'timers' | 'createId' | 'random'
> & {
  readonly seed: bigint;
  readonly serverUrl: string;
  readonly server: ServerHttp;
};

export type AppExampleEnv = {
  readonly env: ClientEnv;
  readonly dispose: () => Promise<void>;
};

function createExampleSqlClientOpener(
  clock: ClientEnv['clock'],
  sqlClients: SqlClientImplEmulatesSqlite[]
): ClientEnv['openSqlClient'] {
  return async () => {
    const client = SqlClientImplEmulatesSqlite.open({
      seed: 1,
      now: () => new Date(clock.now()),
    });
    await client.connect();
    sqlClients.push(client);
    return client;
  };
}

function unavailableRoom(): never {
  throw new Error('appExampleEnv: no room transport in this environment');
}

export function appExampleEnv(host: AppExampleHost): AppExampleEnv {
  const { clock, timers, serverUrl } = host;
  const secureStorage = createSecureStorageStore(createInMemorySecureStorage());
  const sqlClients: SqlClientImplEmulatesSqlite[] = [];
  const env: ClientEnv = {
    clock,
    timers,
    createId: host.createId,
    random: host.random,
    seed: host.seed,
    server: host.server,
    events: createInMemoryPubSub({ logger: createNoopLogger() }),
    createPubSub: () => createInMemoryPubSub({ logger: createNoopLogger() }),
    openSqlClient: createExampleSqlClientOpener(clock, sqlClients),
    kv: new KvImplInMemory(),
    secureStorage,
    room: unavailableRoom,
    ...createInMemoryClientPorts({ clock, timers, origin: serverUrl }),
    serverUrl,
    createAuthClient: inhouseAuthClientFactory({
      serverUrl,
      clock,
      timers,
      secureStorage,
      openAuthSession: () => Promise.resolve({ type: 'cancel' }),
      callbackUrl: `${serverUrl}/sso-callback`,
    }),
    openExternalUrl: () => Promise.resolve(),
    resolveDatabaseName: ({ userId }) => `harness_client_${userId}`,
    moderation: shippedModerationRules(),
  };
  return {
    env,
    dispose: async () => {
      for (const client of sqlClients) await client.disconnect();
    },
  };
}
