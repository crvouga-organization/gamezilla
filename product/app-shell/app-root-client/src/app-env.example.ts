import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { createDirectMessages } from '@product/app-module-shared/direct-messages';
import type { ServerHttp } from '@product/app-module-shared/sync';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { createInMemoryClientPorts } from './in-memory-client-ports';

type AppExampleHost = Pick<
  ClientEnv,
  'clock' | 'timers' | 'createId' | 'random'
> & {
  readonly seed: bigint;
  readonly serverUrl: string;
  readonly server: ServerHttp;
  readonly authClient: (
    secureStorage: ClientEnv['secureStorage']
  ) => ClientEnv['createAuthClient'];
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
    directMessages: createDirectMessages(),
    createPubSub: () => createInMemoryPubSub({ logger: createNoopLogger() }),
    openSqlClient: createExampleSqlClientOpener(clock, sqlClients),
    kv: new KvImplInMemory(),
    secureStorage,
    room: unavailableRoom,
    ...createInMemoryClientPorts({ clock, timers, origin: serverUrl }),
    serverUrl,
    createAuthClient: host.authClient(secureStorage),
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
