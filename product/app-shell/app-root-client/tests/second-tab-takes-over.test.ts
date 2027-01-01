import { expect, test } from 'bun:test';
import { createInMemoryPage } from '@platform/browser-shared/in-memory-page-lifecycle';
import { createInMemoryTabLocks } from '@platform/browser-shared/in-memory-tab-locks';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { createInMemoryNetworkStatePort } from '@platform/device-shared/network-state';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createAppLocalSyncEngine } from '@product/app-env-client/create-local-sync-engine';
import { composeSubs } from '@product/app-module-shared/compose';
import { createSyncLeasePort } from '@product/app-sync-shared/sync-owner-lock';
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

function sharedConnection(db: SqlClient): SqlClient {
  return {
    query: (query) => db.query(query),
    run: (query) => db.run(query),
    transaction: (run) => db.transaction(run),
    prepare: (query) => db.prepare(query),
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
  };
}

type HarnessClock = ReturnType<typeof createHarnessClock>;

function acceptUploads(
  clock: HarnessClock['clock'],
  uploaded: (id: string) => void
) {
  return (url: unknown, init?: RequestInit): Promise<Response> => {
    if (!String(url).endsWith('/api/mutations'))
      return Promise.resolve(Response.json({ responses: [] }));
    const body: unknown = JSON.parse(String(init?.body));
    if (
      !body ||
      typeof body !== 'object' ||
      !('mutations' in body) ||
      !Array.isArray(body.mutations)
    )
      throw new Error('Expected a mutation batch');
    const mutations = body.mutations.map((item: unknown) => {
      if (
        !item ||
        typeof item !== 'object' ||
        !('id' in item) ||
        typeof item.id !== 'string'
      )
        throw new Error('Expected a mutation ID');
      return { id: item.id };
    });
    for (const { id } of mutations) uploaded(id);
    return Promise.resolve(
      Response.json({
        ok: true,
        serverTimeMs: clock.now(),
        ackSeq: mutations.length,
        verdicts: mutations.map(({ id }) => ({
          mutationId: id,
          status: 'applied',
        })),
      })
    );
  };
}

async function openTab(
  tab: string,
  shared: HarnessClock & {
    readonly db: SqlClient;
    readonly locks: TabLocks;
    readonly uploads: string[];
    readonly createId: () => string;
  }
) {
  const { clock, timers, db, locks, uploads, createId } = shared;
  const liveConnections: string[] = [];
  const engine = await createAppLocalSyncEngine({
    loadApp: () => Promise.resolve({ ...app, sessionQueries: [] }),
    config: { getApiUrl: () => 'https://api.test' },
    fetchFn: acceptUploads(clock, (id) => uploads.push(`${tab}: ${id}`)),
    userId: 'alice',
    databaseName: 'user_alice',
    getFreshAuthToken: () => Promise.resolve(null),
    auth: {
      getAccountId: () => 'alice',
      getDeviceId: () => 'device-1',
      getSessionToken: () => 'opaque-token',
    },
    clock,
    timers,
    createId,
    random: () => 0.5,
    network: createInMemoryNetworkStatePort(),
    moderation: shippedModerationRules(),
    mutationRegistry: {},
    openSqlClient: () => Promise.resolve(sharedConnection(db)),
    syncLease: createSyncLeasePort({
      locks,
      page: createInMemoryPage().page,
      timers,
    }),
    createPubSub: () => {
      liveConnections.push(tab);
      return null;
    },
  });
  await engine.connect();
  return { engine, liveConnections };
}

async function browser() {
  const locks = createInMemoryTabLocks();
  const harness = createHarnessClock();
  const { clock } = harness;
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const uploads: string[] = [];
  let ids = 0;
  const createId = () => `id-${String((ids += 1))}`;
  const save = async (id: string, seq: number, wake: () => void) => {
    const at = new Date(clock.now()).toISOString();
    await db.run(sql`
      INSERT INTO sync_engine_mutations (
        id, name, args, client_id, seq, created_at, updated_at, deleted_at
      ) VALUES (
        ${id}, ${'note'}, ${'{}'}, ${'device-1'}, ${seq}, ${at}, ${at}, ${null}
      )
    `);
    wake();
  };
  const settle = async () => {
    for (let step = 0; step < 40; step += 1) {
      for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
      clock.advance(100);
    }
  };
  const tab = (name: string) =>
    openTab(name, { ...harness, db, locks, uploads, createId });
  return { db, locks, uploads, openTab: tab, save, settle };
}

// regression: second-tab-never-saves
test('closing the first tab hands saving and live updates to the second', async () => {
  const b = await browser();
  const first = await b.openTab('first');
  const second = await b.openTab('second');
  await b.settle();
  expect(second.liveConnections).toEqual([]);

  await b.save('both-open', 1, first.engine.wakeUploads);
  await b.settle();
  expect(b.uploads).toEqual(['first: both-open']);

  await first.engine.disconnect();
  await b.save('first-closed', 2, second.engine.wakeUploads);
  await b.settle();
  expect(b.uploads).toEqual(['first: both-open', 'second: first-closed']);
  expect(second.liveConnections).toEqual(['second']);

  await second.engine.disconnect();
  await b.db.disconnect();
});

test('a second tab that closes first stops waiting to take over', async () => {
  const b = await browser();
  const first = await b.openTab('first');
  const second = await b.openTab('second');
  expect(b.locks.waiting('sync-owner:user_alice')).toBe(1);
  await second.engine.disconnect();
  expect(b.locks.waiting('sync-owner:user_alice')).toBe(0);
  await first.engine.disconnect();
  await b.db.disconnect();
});
