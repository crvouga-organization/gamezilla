import { expect, test } from 'bun:test';
import { createAppLocalSyncEngine } from '@libs/app-env-client-ts/create-local-sync-engine';
import { createSyncLeasePort } from '@libs/app-root-shared-ts/sync-owner-lock';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { composeSubs } from '@libs/sub-shared-ts/compose';
import { createInMemoryPage } from '@pkgs/browser-root-shared-ts/in-memory-page-lifecycle';
import { createInMemoryTabLocks } from '@pkgs/browser-root-shared-ts/in-memory-tab-locks';
import type { TabLocks } from '@pkgs/browser-root-shared-ts/tab-locks';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { createInMemoryNetworkStatePort } from '@pkgs/device-shared-ts/network-state';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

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
    if (init?.method === 'OPTIONS')
      return Promise.resolve(new Response(null, { status: 204 }));
    if (!String(url).endsWith('/api/mutations'))
      return Promise.resolve(Response.json({ responses: [] }));
    const { mutations }: { mutations: readonly { id: string }[] } = JSON.parse(
      String(init?.body)
    );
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
