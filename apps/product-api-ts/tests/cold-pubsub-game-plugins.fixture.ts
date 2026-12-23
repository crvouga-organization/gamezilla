import { mock } from 'bun:test';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

const counts = {
  gamePlugins: 0,
  appSubs: 0,
  turnGames: 0,
};

await mock.module('@libs/games-shared-ts/game-plugins', () => {
  counts.gamePlugins += 1;
  return { GAME_DEFINITIONS: [] };
});

await mock.module('@libs/runtime-shared-ts/app-subs', () => {
  counts.appSubs += 1;
  return { APP: {}, APP_SUBS: [] };
});

await mock.module('@libs/game-catalog-shared-ts/turn-games', () => {
  counts.turnGames += 1;
  return { TURN_GAMES: { games: [] } };
});

const { createHarnessClock } = await import(
  '@pkgs/clock-shared-ts/harness-clock'
);
const { ObjectStoreImplInMemory } = await import(
  '@pkgs/object-store-root-shared-ts/impl-in-memory'
);
const { createRecordSecretStore } = await import(
  '@pkgs/secret-store-shared-ts/record-secret-store'
);
const { attachRequestReadScope } = await import(
  '@pkgs/sql-client-root-shared-ts/statement-cache'
);
const { mountProductApp } = await import(
  '@apps/product-api-ts/product-server-mount'
);
const { DEFERRED_FOREGROUND_OUTBOX_TYPES } = await import(
  '@libs/runtime-server-ts/deferred-game-servers'
);
const { prepareOutboxConsumers } = await import(
  '@libs/app-root-server-ts/outbox-drain'
);
const { APP_AUTH_PROVIDER } = await import(
  '@libs/runtime-server-ts/app-auth-provider'
);
const { shippedModerationRules } = await import(
  '@libs/moderation-shared-ts/moderation-rules'
);

const unavailable = (): never => {
  throw new Error('room unused');
};
const noRooms = {
  read: unavailable,
  hasAuthority: unavailable,
  setAvailability: unavailable,
  send: unavailable,
  disconnect: unavailable,
  sendAndDisconnect: unavailable,
  eraseIdentity: unavailable,
};

const { clock, timers } = createHarnessClock({ startMs: 0 });
const db: SqlClient = attachRequestReadScope<SqlClient>({
  connect: async () => undefined,
  disconnect: async () => undefined,
  query: async () => [],
  run: async () => ({ changes: 0, lastInsertRowid: 0 }),
  prepare: () => {
    throw new Error('unused');
  },
  transaction: async (fn) => fn(db),
});

const mounted = mountProductApp({
  billing: null,
  rooms: noRooms,
  serverEnv: {
    clock,
    timers,
    createId: () => 'id',
    random: () => 0.5,
    seed: 1n,
    openSqlClient: async () => db,
    events: null,
    kv: null,
    blob: new ObjectStoreImplInMemory(),
    billing: null,
    secrets: createRecordSecretStore({}),
    auth: APP_AUTH_PROVIDER,
    moderation: shippedModerationRules(),
    protection: 'standard',
    serverUrl: 'https://api.example.test',
    skipDatabaseUrlPolicy: true,
    fetch: () => Promise.reject(new Error('no network')),
  },
});

const topics = await mounted.servers.pubsubTopics({
  actorId: 'guest-1',
  deviceId: 'device-1',
  accountId: null,
  db,
  nowMs: 0,
});
await prepareOutboxConsumers([
  ...new Set(
    mounted.servers.outboxConsumers
      .all()
      .map((consumer) => consumer.on.type)
      .filter((type) => !DEFERRED_FOREGROUND_OUTBOX_TYPES.has(type))
  ),
]);
await prepareOutboxConsumers();
const afterPubsubTopics = { ...counts };

await import('@libs/games-shared-ts/game-plugins');
await import('@libs/runtime-shared-ts/app-subs');
await import('@libs/game-catalog-shared-ts/turn-games');

process.stdout.write(
  `${JSON.stringify({ topics, afterPubsubTopics, afterTouch: { ...counts } })}\n`
);
