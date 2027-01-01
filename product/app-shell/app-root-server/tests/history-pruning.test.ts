import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { REQUESTS_KEPT_MS } from '@platform/matchmaking-sql-shared/earlier-searches';
import { writeReceipt } from '@platform/matchmaking-sql-shared/receipts';
import { matchmakingRequests } from '@platform/matchmaking-sql-shared/tables';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { PRUNE_BLOB_BATCH } from '@platform/sync-engine-results-shared/storage-limits';
import {
  HistoryPruner,
  pruneExpiredConsumedRoomTickets,
  pruneExpiredExports,
  pruneExpiredIssuedRoomTickets,
  pruneExpiredSearchPreparations,
  pruneExpiredSearchWithdrawals,
} from '@product/app-root-server/history-pruning';
import { ROOM_TICKET_LIFETIME_MS } from '@product/app-root-server/room-ticket';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const BASE_MINUTE_0 = Date.parse('2026-11-29T12:00:00.000Z');

async function createTicketAndPrivacyTables(db: SqlClientImplBunSqlite) {
  await db.run(sql`
    CREATE TABLE auth_issued_room_tickets (
      id TEXT PRIMARY KEY,
      device_id TEXT,
      expires_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE auth_consumed_room_tickets (
      id TEXT PRIMARY KEY,
      expires_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE profile_account_privacy (
      id TEXT PRIMARY KEY,
      owner_id TEXT UNIQUE,
      deletion_at TEXT,
      erase_by TEXT,
      erased_at TEXT,
      export_status TEXT,
      requested_at TEXT,
      ready_at TEXT,
      export_detail TEXT,
      export_summary TEXT,
      cancellation_status TEXT,
      legal_purpose TEXT,
      legal_end_condition TEXT
    )
  `);
}

async function createBlobTables(db: SqlClientImplBunSqlite) {
  await db.run(sql`
    CREATE TABLE sync_engine_blobs (
      id TEXT PRIMARY KEY,
      blob_id TEXT UNIQUE,
      actor_id TEXT,
      size INTEGER,
      content_type TEXT,
      sha256 TEXT,
      state TEXT,
      received_bytes INTEGER,
      expires_at TEXT,
      ready_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE sync_engine_blob_chunks (
      id TEXT PRIMARY KEY,
      blob_id TEXT,
      chunk_index INTEGER,
      size INTEGER,
      sha256 TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE sync_engine_blob_refs (
      id TEXT PRIMARY KEY,
      blob_id TEXT,
      mutation_id TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE sync_engine_operations (
      id TEXT PRIMARY KEY,
      mutation_id TEXT UNIQUE,
      status TEXT,
      completed_at TEXT
    )
  `);
}

async function openPruningDb() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await createTicketAndPrivacyTables(db);
  await createBlobTables(db);
  return db;
}

function countingObjectStore() {
  const objectStore = new ObjectStoreImplInMemory();
  let listCalls = 0;
  const counted = new Proxy(objectStore, {
    get(target, prop, receiver) {
      if (prop === 'listKeys') {
        return async (prefix?: string) => {
          listCalls += 1;
          return target.listKeys(prefix);
        };
      }
      const value: unknown = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { objectStore, counted, listCalls: () => listCalls };
}

async function runPrunerAt(
  db: SqlClientImplBunSqlite,
  objectStore: ReturnType<typeof countingObjectStore>['counted'],
  atMs: number
) {
  const pruner = new HistoryPruner({
    db,
    clock: { now: () => atMs },
    reconcileSinceMs: atMs - 30_000,
    shouldYield: () => false,
    objectStore,
  });
  await pruner.workUntil(atMs + 10_000);
}

test('preparations last through the exact retention boundary and expire oldest first in bounded batches', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables([matchmakingRequests]));
    const cutoff = BASE_MINUTE_0 - REQUESTS_KEPT_MS;
    for (const [requestId, offset] of [
      ['boundary', 0],
      ['tie-b', -1],
      ['new', 1],
      ['tie-a', -1],
      ['oldest', -2],
    ] as const) {
      await writeReceipt(db, {
        input: { ownerId: 'alice', requestId },
        kind: 'prepare',
        iso: new Date(cutoff + offset).toISOString(),
        result: {},
      });
    }
    const kept = async () => {
      const rows = await db.query(sql<{ request_id: string }>`
        SELECT request_id FROM matchmaking_requests ORDER BY created_at, request_id
      `);
      return rows.map((row) => row.request_id);
    };
    await expect(
      pruneExpiredSearchPreparations(db, BASE_MINUTE_0, -1)
    ).rejects.toThrow('search preparation prune limit must be positive');
    const prune = () => pruneExpiredSearchPreparations(db, BASE_MINUTE_0, 2);
    expect(await prune()).toBe(2);
    expect(await kept()).toEqual(['tie-b', 'boundary', 'new']);
    expect(await prune()).toBe(1);
    expect(await prune()).toBe(0);
    expect(await kept()).toEqual(['boundary', 'new']);
  } finally {
    await db.disconnect();
  }
});

test('a withdrawal expires only its own simultaneous late-find marker', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables([matchmakingRequests]));
    const cutoff = BASE_MINUTE_0 - REQUESTS_KEPT_MS;
    const old = new Date(cutoff - 1).toISOString();
    const boundary = new Date(cutoff).toISOString();
    const blocked = { outcome: 'unavailable', participantId: null };
    const put = (
      requestId: string,
      kind: string,
      result: unknown,
      { iso = old, ownerId = 'alice' } = {}
    ) => writeReceipt(db, { input: { ownerId, requestId }, kind, result, iso });
    const target = (id: string, owner = 'alice') => ({
      searchId: JSON.stringify([owner, id]),
    });
    await put('pending', 'begin', blocked);
    await put('first', 'withdraw', target('pending'));
    await put('duplicate', 'withdraw', target('pending'));
    await put('legacy', 'begin', blocked, {
      iso: new Date(cutoff - 2).toISOString(),
    });
    await put('different-time', 'withdraw', target('legacy'));
    await put('unrelated', 'begin', blocked);
    await put('current', 'begin', blocked, { iso: boundary });
    await put('fresh', 'withdraw', target('current'), { iso: boundary });
    await put('other', 'begin', blocked, { ownerId: 'bob' });
    await put('foreign', 'withdraw', target('other', 'bob'));
    const prune = (now = BASE_MINUTE_0) =>
      pruneExpiredSearchWithdrawals(db, now, 2);
    const kept = async () => {
      const rows = await db.query(sql<{ request_id: string }>`
        SELECT request_id FROM matchmaking_requests ORDER BY request_id
      `);
      return rows.map((row) => row.request_id);
    };
    expect(await prune()).toBe(2);
    expect(await prune()).toBe(2);
    expect(await prune()).toBe(0);
    expect(await kept()).toEqual([
      'current',
      'fresh',
      'legacy',
      'other',
      'unrelated',
    ]);
    expect(await prune(BASE_MINUTE_0 + 1)).toBe(1);
    expect(await kept()).toEqual(['legacy', 'other', 'unrelated']);
  } finally {
    await db.disconnect();
  }
});

test.each([
  { name: 'preparation', prune: pruneExpiredSearchPreparations, lookups: 1 },
  { name: 'withdrawal', prune: pruneExpiredSearchWithdrawals, lookups: 2 },
])(
  '$name expiry reads one indexed range and looks up receipt IDs by primary key',
  async ({ prune, lookups }) => {
    const db = SqlClientImplBunSqlite.openMemory();
    await db.connect();
    try {
      await reconcileSqliteSchema(db, registerTables([matchmakingRequests]));
      const steps: string[] = [];
      await prune(
        {
          query: async (statement) => {
            const plan = await db.query(
              sql<{ detail: string }>`EXPLAIN QUERY PLAN ${statement}`
            );
            steps.push(...plan.map(({ detail }) => detail));
            return [];
          },
        },
        BASE_MINUTE_0,
        25
      );
      expect(
        steps.filter((s) => s.includes('(kind=? AND created_at<?)'))
      ).toHaveLength(1);
      expect(steps.filter((s) => s.includes('(id=?)'))).toHaveLength(lookups);
      expect(
        steps.filter((s) => s !== 'SCAN e' && /SCAN |TEMP B-TREE/.test(s))
      ).toEqual([]);
    } finally {
      await db.disconnect();
    }
  }
);

test('expired issued and consumed room tickets are pruned in bounded idempotent batches', async () => {
  const db = await openPruningDb();
  try {
    const now = BASE_MINUTE_0 + 2 * MINUTE_MS;
    const expiredAt = new Date(now - ROOM_TICKET_LIFETIME_MS).toISOString();
    const freshAt = new Date(now - ROOM_TICKET_LIFETIME_MS + 1).toISOString();

    for (let i = 0; i < 30; i += 1) {
      const id = `exp-${String(i).padStart(2, '0')}`;
      await db.run(
        sql`INSERT INTO auth_issued_room_tickets (id, device_id, expires_at) VALUES (${id}, ${'d1'}, ${expiredAt})`
      );
      await db.run(
        sql`INSERT INTO auth_consumed_room_tickets (id, expires_at) VALUES (${id}, ${expiredAt})`
      );
    }
    await db.run(
      sql`INSERT INTO auth_issued_room_tickets (id, device_id, expires_at) VALUES (${'keep'}, ${'d1'}, ${freshAt})`
    );
    await db.run(
      sql`INSERT INTO auth_consumed_room_tickets (id, expires_at) VALUES (${'keep'}, ${freshAt})`
    );

    expect(await pruneExpiredIssuedRoomTickets(db, now, 25)).toBe(25);
    expect(await pruneExpiredIssuedRoomTickets(db, now, 25)).toBe(5);
    expect(await pruneExpiredIssuedRoomTickets(db, now, 25)).toBe(0);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM auth_issued_room_tickets`
      )
    ).toEqual([{ id: 'keep' }]);

    expect(await pruneExpiredConsumedRoomTickets(db, now, 25)).toBe(25);
    expect(await pruneExpiredConsumedRoomTickets(db, now, 25)).toBe(5);
    expect(await pruneExpiredConsumedRoomTickets(db, now, 25)).toBe(0);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM auth_consumed_room_tickets`
      )
    ).toEqual([{ id: 'keep' }]);
  } finally {
    await db.disconnect();
  }
});

test('overdue Ready personal data exports expire in bounded idempotent batches without touching fresh or other rows', async () => {
  const db = await openPruningDb();
  try {
    const now = BASE_MINUTE_0 + 7 * MINUTE_MS;
    const overdueAt = new Date(now - 7 * DAY_MS).toISOString();
    const freshAt = new Date(now - 7 * DAY_MS + 1).toISOString();

    for (let i = 0; i < 30; i += 1) {
      const id = `old-${String(i).padStart(2, '0')}`;
      await db.run(
        sql`INSERT INTO profile_account_privacy (id, owner_id, export_status, ready_at, export_detail, export_summary) VALUES (${id}, ${id}, ${'Ready'}, ${overdueAt}, ${'{"secret":true}'}, ${'summary'})`
      );
    }
    await db.run(
      sql`INSERT INTO profile_account_privacy (id, owner_id, export_status, ready_at, export_detail, export_summary) VALUES (${'fresh'}, ${'fresh'}, ${'Ready'}, ${freshAt}, ${'{"fresh":true}'}, ${'fresh'})`
    );
    await db.run(
      sql`INSERT INTO profile_account_privacy (id, owner_id, export_status, ready_at, export_detail, export_summary) VALUES (${'preparing'}, ${'preparing'}, ${'Preparing'}, ${overdueAt}, ${null}, ${null})`
    );

    expect(await pruneExpiredExports(db, now, 25)).toBe(25);
    expect(await pruneExpiredExports(db, now, 25)).toBe(5);
    expect(await pruneExpiredExports(db, now, 25)).toBe(0);

    const remainingReady = await db.query(sql<{
      id: string;
      export_status: string;
      export_detail: string | null;
      export_summary: string | null;
    }>`
      SELECT id, export_status, export_detail, export_summary
      FROM profile_account_privacy
      WHERE export_status IN (${'Ready'}, ${'Preparing'})
      ORDER BY id
    `);
    expect(remainingReady).toEqual([
      {
        id: 'fresh',
        export_status: 'Ready',
        export_detail: '{"fresh":true}',
        export_summary: 'fresh',
      },
      {
        id: 'preparing',
        export_status: 'Preparing',
        export_detail: null,
        export_summary: null,
      },
    ]);
    const expired = await db.query(sql<{
      n: number;
      with_payload: number;
    }>`
      SELECT COUNT(*) AS n,
             SUM(CASE WHEN export_detail IS NOT NULL OR export_summary IS NOT NULL THEN 1 ELSE 0 END) AS with_payload
      FROM profile_account_privacy
      WHERE export_status = ${'Expired'}
    `);
    expect(expired).toEqual([{ n: 30, with_payload: 0 }]);
  } finally {
    await db.disconnect();
  }
});

test('HistoryPruner runs room ticket sweeps at minute 2 and export sweeps at minute 7', async () => {
  const db = await openPruningDb();
  const store = countingObjectStore();
  try {
    const expiredTicket = new Date(
      BASE_MINUTE_0 - ROOM_TICKET_LIFETIME_MS
    ).toISOString();
    const overdueExport = new Date(BASE_MINUTE_0 - 7 * DAY_MS).toISOString();
    await db.run(
      sql`INSERT INTO auth_issued_room_tickets (id, device_id, expires_at) VALUES (${'t1'}, ${'d1'}, ${expiredTicket})`
    );
    await db.run(
      sql`INSERT INTO auth_consumed_room_tickets (id, expires_at) VALUES (${'t1'}, ${expiredTicket})`
    );
    await db.run(
      sql`INSERT INTO profile_account_privacy (id, owner_id, export_status, ready_at, export_detail, export_summary) VALUES (${'e1'}, ${'e1'}, ${'Ready'}, ${overdueExport}, ${'{}'}, ${'s'})`
    );

    await runPrunerAt(db, store.counted, BASE_MINUTE_0 + 7 * MINUTE_MS);
    expect(store.listCalls()).toBe(0);
    expect(
      await db.query(
        sql<{
          export_status: string;
        }>`SELECT export_status FROM profile_account_privacy WHERE id = ${'e1'}`
      )
    ).toEqual([{ export_status: 'Expired' }]);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM auth_issued_room_tickets`
      )
    ).toEqual([{ id: 't1' }]);

    await runPrunerAt(db, store.counted, BASE_MINUTE_0 + 2 * MINUTE_MS);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM auth_issued_room_tickets`
      )
    ).toEqual([]);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM auth_consumed_room_tickets`
      )
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('HistoryPruner skips empty blob stores and drains expired blobs across bounded batches at minute 7', async () => {
  const db = await openPruningDb();
  const store = countingObjectStore();
  try {
    const totalExpired = PRUNE_BLOB_BATCH + 2;
    const blobExpiredAt = new Date(BASE_MINUTE_0 - 1_000).toISOString();
    const blobFreshAt = new Date(BASE_MINUTE_0 + DAY_MS).toISOString();
    for (let i = 0; i < totalExpired; i += 1) {
      const blobId = `blob-${String(i).padStart(2, '0')}`;
      await db.run(
        sql`INSERT INTO sync_engine_blobs (id, blob_id, actor_id, size, content_type, sha256, state, received_bytes, expires_at, ready_at) VALUES (${blobId}, ${blobId}, ${'a1'}, ${1}, ${'application/octet-stream'}, ${'abc'}, ${'ready'}, ${1}, ${blobExpiredAt}, ${blobExpiredAt})`
      );
      await store.objectStore.put(
        `sync-blobs/${blobId}/chunk-000000`,
        new Uint8Array([i]),
        'application/octet-stream'
      );
    }
    await db.run(
      sql`INSERT INTO sync_engine_blobs (id, blob_id, actor_id, size, content_type, sha256, state, received_bytes, expires_at, ready_at) VALUES (${'keep'}, ${'keep'}, ${'a1'}, ${1}, ${'application/octet-stream'}, ${'abc'}, ${'ready'}, ${1}, ${blobFreshAt}, ${blobFreshAt})`
    );
    await store.objectStore.put(
      'sync-blobs/keep/chunk-000000',
      new Uint8Array([99]),
      'application/octet-stream'
    );

    await runPrunerAt(db, store.counted, BASE_MINUTE_0);
    expect(store.listCalls()).toBe(0);

    await runPrunerAt(db, store.counted, BASE_MINUTE_0 + 7 * MINUTE_MS);
    expect(store.listCalls()).toBe(totalExpired);
    expect(
      await db.query(
        sql<{ blob_id: string }>`SELECT blob_id FROM sync_engine_blobs`
      )
    ).toEqual([{ blob_id: 'keep' }]);
    expect(
      await store.objectStore.head('sync-blobs/blob-00/chunk-000000')
    ).toBe(false);
    expect(
      await store.objectStore.head(
        `sync-blobs/blob-${String(totalExpired - 1).padStart(2, '0')}/chunk-000000`
      )
    ).toBe(false);
    expect(await store.objectStore.head('sync-blobs/keep/chunk-000000')).toBe(
      true
    );
  } finally {
    await db.disconnect();
  }
});

test('HistoryPruner ignores missing expiry tables gracefully', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    const store = countingObjectStore();
    for (const minute of [2, 7]) {
      await runPrunerAt(db, store.counted, BASE_MINUTE_0 + minute * MINUTE_MS);
    }
    expect(store.listCalls()).toBe(0);
  } finally {
    await db.disconnect();
  }
});
