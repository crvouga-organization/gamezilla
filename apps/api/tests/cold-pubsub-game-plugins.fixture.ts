import { mock } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';

const counts = {
  gamePlugins: 0,
  appSubs: 0,
  turnGames: 0,
};

await mock.module('@product/game-plugins-shared/game-plugins', () => {
  counts.gamePlugins += 1;
  return { GAME_DEFINITIONS: [] };
});

await mock.module('@product/app-shell-shared/app-subs', () => {
  counts.appSubs += 1;
  return { APP: {}, APP_SUBS: [] };
});

await mock.module('@product/game-catalog-shared/turn-games', () => {
  counts.turnGames += 1;
  return { TURN_GAMES: { games: [] } };
});

const { createHarnessClock } = await import(
  '@platform/clock-shared/harness-clock'
);
const { ObjectStoreImplInMemory } = await import(
  '@platform/object-store-shared/impl-in-memory'
);
const { createRecordSecretStore } = await import(
  '@platform/secret-store-shared/record-secret-store'
);
const { attachRequestReadScope } = await import(
  '@platform/sql-client-shared/statement-cache'
);
const { mountProductApp } = await import('@apps/api/product-server-mount');
const { DEFERRED_FOREGROUND_OUTBOX_TYPES } = await import(
  '@product/app-shell-server/deferred-game-servers'
);
const { prepareOutboxConsumers } = await import(
  '@product/app-root-server/outbox-drain'
);
const { APP_AUTH_PROVIDER } = await import(
  '@product/app-shell-server/app-auth-provider'
);
const { shippedModerationRules } = await import(
  '@product/moderation-shared/moderation-rules'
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

const mounted = await mountProductApp({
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

await import('@product/game-plugins-shared/game-plugins');
await import('@product/app-shell-shared/app-subs');
await import('@product/game-catalog-shared/turn-games');

process.stdout.write(
  `${JSON.stringify({ topics, afterPubsubTopics, afterTouch: { ...counts } })}\n`
);
