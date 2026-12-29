import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { createInMemoryNetworkStatePort } from '@platform/device-shared/network-state';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import type { CreateAppLocalSyncEngineArgs } from '@product/app-env-client/create-local-sync-engine';
import { createAppLocalSyncEngine } from '@product/app-env-client/create-local-sync-engine';
import { composeSubs } from '@product/app-module-shared/compose';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';

const app = composeSubs([
  {
    name: 'probe',
    tables: [
      defineTable({
        domain: 'probe',
        name: 'probe_items',
        columns: { label: 'text' },
      }),
    ],
    topicMap: {},
    queries: [],
    mutations: () => Promise.resolve([]),
  },
]);

const engines: SyncEngine[] = [];
const opened: SqlClient[] = [];

afterEach(async () => {
  for (const engine of engines.splice(0)) await engine.disconnect();
  for (const client of opened.splice(0)) await client.disconnect();
});

function startingEngine(sent: string[]) {
  const clock = createHarnessClock();
  const database = Promise.withResolvers<void>();
  let ids = 0;
  const args: CreateAppLocalSyncEngineArgs = {
    loadApp: () => Promise.resolve({ ...app, sessionQueries: ['probe'] }),
    config: { getApiUrl: () => 'https://api.test' },
    fetchFn: (url, init) => {
      sent.push(`${init?.method} ${new URL(String(url)).pathname}`);
      return Promise.resolve(
        Response.json({ responses: [{ status: 'not_modified' }] })
      );
    },
    userId: 'alice',
    databaseName: 'user_alice',
    getFreshAuthToken: () => Promise.resolve(null),
    auth: {
      getAccountId: () => 'alice',
      getDeviceId: () => 'device-1',
      getSessionToken: () => 'opaque-token',
    },
    clock: clock.clock,
    timers: clock.timers,
    createId: () => `id-${++ids}`,
    random: () => 0.5,
    network: createInMemoryNetworkStatePort(),
    moderation: shippedModerationRules(),
    mutationRegistry: {},
    openSqlClient: async () => {
      await database.promise;
      const client = SqlClientImplEmulatesSqlite.open();
      await client.connect();
      opened.push(client);
      return client;
    },
    createPubSub: () => null,
  };
  return { clock, args, openDatabase: () => database.resolve() };
}

async function settles(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 2000 && !done(); turn += 1) await Promise.resolve();
  expect(done()).toBe(true);
}

// regression: every-open-sends-requests-that-ask-for-nothing
test('an opening app sends its questions and nothing ahead of them', async () => {
  const sent: string[] = [];
  const start = startingEngine(sent);
  const engine = createAppLocalSyncEngine(start.args);
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
  expect(sent).toEqual([]);

  start.openDatabase();
  engines.push(await engine);
  await engines[0]?.connect();
  start.clock.clock.advance(0);
  await settles(() => sent.length > 0);
  expect(new Set(sent)).toEqual(new Set(['POST /api/query']));
});
