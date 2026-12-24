import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import {
  defineMutation,
  rememberRead,
} from '@pkgs/sync-engine-shared-ts/define-mutation';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import { defineTopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';

async function openBatchDb(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(sql`
    CREATE TABLE items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )
  `);
  return db;
}

function wrapWaveTracker(inner: SqlClient) {
  let inFlight = 0;
  let waves = 0;
  const waveOf: Array<{ readonly sql: string; readonly wave: number }> = [];
  const track = async <T>(text: string, work: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) waves += 1;
    const currentWave = waves;
    inFlight += 1;
    waveOf.push({ sql: text.trim(), wave: currentWave });
    await Promise.resolve();
    await Promise.resolve();
    try {
      return await work();
    } finally {
      inFlight -= 1;
    }
  };
  const wrapLeaf = (client: SqlClient): SqlClient => ({
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (q) => client.prepare(q),
    query: (q) => track(q.sql, () => client.query(q)),
    run: (q) => track(q.sql, () => client.run(q)),
    transaction: (fn, mode) => client.transaction(fn, mode),
  });
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => track(q.sql, () => inner.query(q)),
    run: (q) => track(q.sql, () => inner.run(q)),
    transaction: (fn, mode) =>
      inner.transaction((tx) => fn(wrapLeaf(tx)), mode),
  };
  return { db, waveOf };
}

function readItem(
  tx: Pick<SqlClient, 'query'>,
  id: string
): Promise<readonly { id: string }[]> {
  return rememberRead(
    tx,
    `item:${id}`,
    () => tx.query(sql<{ id: string }>`SELECT id FROM items WHERE id = ${id}`),
    (value): value is readonly { id: string }[] => Array.isArray(value)
  );
}

const saveSealed = defineMutation({
  name: 'saveSealed',
  sealsAtWrite: true,
  args: z.object({ id: z.string(), title: z.string() }),
  readAhead(tx, args) {
    void readItem(tx, args.id);
  },
  async run(ctx, args) {
    await readItem(ctx.tx, args.id);
    await finishWriteWave(
      ctx.tx,
      ctx.tx.run(
        sql`INSERT INTO items (id, title) VALUES (${args.id}, ${args.title})`
      )
    );
  },
});

function buildBatchApp(db: SqlClient) {
  const clock = createHarnessClock({ startMs: Date.UTC(2026, 11, 9) });
  let seqId = 0;
  return createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => attachRequestReadScope(db),
    queries: queryRegistry([]),
    mutations: mutationRegistry([saveSealed]),
    now: clock.clock.now,
    createId: () => `gen-${++seqId}`,
    topicMap: defineTopicMap({
      items: { topics: () => ['user:alice'] },
    }),
  });
}

test('multi-mutation batches issue SAVEPOINT before readAhead and coalesce non-final sealsAtWrite observability into the write wave', async () => {
  const raw = await openBatchDb();
  const tracker = wrapWaveTracker(raw);
  const app = buildBatchApp(tracker.db);
  try {
    const res = await app.request('http://test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id: 'm-batch-1',
            name: 'saveSealed',
            args: JSON.stringify({ id: 'b-1', title: 'first' }),
            clientId: 'c-1',
            seq: 1,
            createdAt: '2026-12-09T00:00:00.000Z',
            originTraceparent: null,
          },
          {
            id: 'm-batch-2',
            name: 'saveSealed',
            args: JSON.stringify({ id: 'b-2', title: 'second' }),
            clientId: 'c-1',
            seq: 2,
            createdAt: '2026-12-09T00:00:00.000Z',
            originTraceparent: null,
          },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const sqlOrder = tracker.waveOf.map((entry) => entry.sql);
    const firstSavepoint = sqlOrder.findIndex((s) =>
      s.includes('SAVEPOINT sync_engine_mutation')
    );
    const firstReadAhead = sqlOrder.findIndex((s) =>
      s.includes('SELECT id FROM items')
    );
    const firstItemWrite = tracker.waveOf.find((entry) =>
      entry.sql.includes('INSERT INTO items')
    );
    const firstObsWrite = tracker.waveOf.find((entry) =>
      entry.sql.includes('INSERT INTO sync_engine_observability_events')
    );
    expect(firstSavepoint).toBeGreaterThanOrEqual(0);
    expect(firstReadAhead).toBeGreaterThan(firstSavepoint);
    expect(firstObsWrite?.wave).toBe(firstItemWrite?.wave);
  } finally {
    await raw.disconnect();
  }
});
