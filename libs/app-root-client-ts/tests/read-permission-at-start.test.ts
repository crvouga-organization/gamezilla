import { afterEach, expect, test } from 'bun:test';
import type { CreateAppLocalSyncEngineArgs } from '@libs/app-env-client-ts/create-local-sync-engine';
import { createAppLocalSyncEngine } from '@libs/app-env-client-ts/create-local-sync-engine';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { composeSubs } from '@libs/sub-shared-ts/compose';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { createInMemoryNetworkStatePort } from '@pkgs/device-shared-ts/network-state';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';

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

type Sent = {
  readonly method: string | undefined;
  readonly url: string;
  readonly headers: readonly string[];
};

const engines: SyncEngine[] = [];
const opened: SqlClient[] = [];

afterEach(async () => {
  for (const engine of engines.splice(0)) await engine.disconnect();
  for (const client of opened.splice(0)) await client.disconnect();
});

function startingEngine(sent: Sent[]) {
  const clock = createHarnessClock();
  let openDatabase: (() => void) | undefined;
  const databaseOpened = new Promise<void>((resolve) => {
    openDatabase = resolve;
  });
  let ids = 0;
  const args: CreateAppLocalSyncEngineArgs = {
    loadApp: () => Promise.resolve({ ...app, sessionQueries: ['probe'] }),
    config: { getApiUrl: () => 'https://api.test' },
    fetchFn: (url, init) => {
      sent.push({
        method: init?.method,
        url: String(url),
        headers: [...new Headers(init?.headers).keys()].sort(),
      });
      return Promise.resolve(
        init?.method === 'OPTIONS'
          ? new Response(null, { status: 204 })
          : Response.json({ responses: [{ status: 'not_modified' }] })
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
      await databaseOpened;
      const client = SqlClientImplEmulatesSqlite.open();
      await client.connect();
      opened.push(client);
      return client;
    },
    createPubSub: () => null,
  };
  return { clock, args, openDatabase: () => openDatabase?.() };
}

async function settles(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 2000 && !done(); turn += 1) await Promise.resolve();
  expect(done()).toBe(true);
}

test('the app asks the API for permission to load while the device database is still opening', async () => {
  const sent: Sent[] = [];
  const start = startingEngine(sent);
  const reads = () =>
    sent.filter((request) => request.url === 'https://api.test/api/query');

  const engine = createAppLocalSyncEngine(start.args);
  await settles(() => reads().length > 0);
  const [permission] = reads();
  expect(permission?.method).toBe('OPTIONS');

  start.openDatabase();
  engines.push(await engine);
  await engines[0]?.connect();
  start.clock.clock.advance(0);
  await settles(() => reads().some((request) => request.method === 'POST'));
  const load = reads().find((request) => request.method === 'POST');
  expect(permission?.headers).toEqual(load?.headers ?? []);
});
