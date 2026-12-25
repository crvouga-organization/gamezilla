import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import {
  isPostgresTransactionBatched,
  withPostgresTransactionBatching,
} from '@pkgs/sql-client-postgres-server-ts/batch-postgres-tx';
import { openPgClient } from '@pkgs/sql-client-postgres-server-ts/connect';
import {
  attachPipelinedCommit,
  type SqlClient,
  schedulePipelinedCommit,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql, { raw } from '@pkgs/sql-root-shared-ts/sql';

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-tx-batch-')),
});

afterAll(async () => {
  await pg.stop();
});

function recordingClient(inner: SqlClient) {
  const sent: string[] = [];
  const wrapped: SqlClient = {
    ...('dbScope' in inner && inner.dbScope !== undefined
      ? { dbScope: inner.dbScope }
      : {}),
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => {
      sent.push(q.sql.replace(/\s+/g, ' ').trim());
      return inner.query(q);
    },
    run: (q) => {
      sent.push(q.sql.replace(/\s+/g, ' ').trim());
      return inner.run(q);
    },
    transaction: (fn, mode) =>
      inner.transaction(
        (tx) =>
          fn(
            propagateRequestMeta(tx, {
              ...('dbScope' in tx && tx.dbScope !== undefined
                ? { dbScope: tx.dbScope }
                : {}),
              connect: () => tx.connect(),
              disconnect: () => tx.disconnect(),
              prepare: (q) => tx.prepare(q),
              query: (q) => {
                sent.push(q.sql.replace(/\s+/g, ' ').trim());
                return tx.query(q);
              },
              run: (q) => {
                sent.push(q.sql.replace(/\s+/g, ' ').trim());
                return tx.run(q);
              },
              transaction: (nested, nestedMode) =>
                tx.transaction(nested, nestedMode),
            })
          ),
        mode
      ),
  };
  return {
    client: propagateRequestMeta(inner, wrapped),
    sent,
  };
}

test('withPostgresTransactionBatching returns non-Postgres clients unchanged', () => {
  const sqliteLike: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    prepare: () => ({
      query: async () => [],
      run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    }),
    transaction: (fn) => fn(sqliteLike),
  };
  expect(withPostgresTransactionBatching(sqliteLike)).toBe(sqliteLike);
});

test('concurrent reads and disjoint writes coalesce into one Postgres WITH statement', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    await sqlClient.run(
      sql`CREATE TABLE txb_sessions (id TEXT PRIMARY KEY, actor TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL)`
    );
    await sqlClient.run(
      sql`CREATE TABLE txb_applied (id TEXT PRIMARY KEY, status TEXT NOT NULL)`
    );
    await sqlClient.run(
      sql`CREATE TABLE txb_locks (id TEXT PRIMARY KEY, count INT NOT NULL)`
    );
    const createdAt = new Date('2026-12-24T06:00:00.000Z');
    await sqlClient.run(
      sql`INSERT INTO txb_sessions (id, actor, created_at) VALUES (${'s1'}, ${'alice'}, ${createdAt})`
    );
    await sqlClient.run(
      sql`INSERT INTO txb_locks (id, count) VALUES (${'l1'}, ${1})`
    );

    const rec = recordingClient(sqlClient);
    await rec.client.transaction(async (tx) => {
      const batched = withPostgresTransactionBatching(tx);
      const [sessions, claimed, locked] = await Promise.all([
        batched.query(sql<{ id: string; actor: string; created_at: Date }>`
          SELECT id, actor, created_at FROM txb_sessions WHERE id = ${'s1'}
        `),
        batched.query(sql<{ id: string }>`
          INSERT INTO txb_applied (id, status)
          VALUES (${'m1'}, ${'applied'})
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        `),
        batched.run(
          sql`UPDATE txb_locks SET count = count + 1 WHERE id = ${'l1'}`
        ),
      ]);

      expect(sessions).toHaveLength(1);
      expect(sessions[0]?.actor).toBe('alice');
      expect(sessions[0]?.created_at.toISOString()).toBe(
        createdAt.toISOString()
      );
      expect(claimed).toEqual([{ id: 'm1' }]);
      expect(locked).toEqual({ changes: 1, lastInsertRowid: 0 });
    });

    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toMatch(/^WITH _b0 AS MATERIALIZED \(/);
    expect(rec.sent[0]).toContain('INSERT INTO txb_applied');
    expect(rec.sent[0]).toContain('UPDATE txb_locks');
  } finally {
    await sqlClient.disconnect();
  }
});

test('read before same-table write preserves pre-write snapshot; write before same-table read splits in order', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    await sqlClient.run(
      sql`CREATE TABLE txb_order (id TEXT PRIMARY KEY, val INT NOT NULL)`
    );
    await sqlClient.run(
      sql`CREATE TABLE txb_side (id TEXT PRIMARY KEY, note TEXT NOT NULL)`
    );
    await sqlClient.run(
      sql`INSERT INTO txb_order (id, val) VALUES (${'k1'}, ${10})`
    );
    await sqlClient.run(
      sql`INSERT INTO txb_side (id, note) VALUES (${'n1'}, ${'ok'})`
    );

    const rec = recordingClient(sqlClient);
    await rec.client.transaction(async (tx) => {
      const batched = withPostgresTransactionBatching(tx);
      const [before, updated, after] = await Promise.all([
        batched.query(
          sql<{ val: number }>`SELECT val FROM txb_order WHERE id = ${'k1'}`
        ),
        batched.run(sql`UPDATE txb_order SET val = ${20} WHERE id = ${'k1'}`),
        batched.query(
          sql<{ val: number }>`SELECT val FROM txb_order WHERE id = ${'k1'}`
        ),
      ]);
      expect(before).toEqual([{ val: 10 }]);
      expect(updated.changes).toBe(1);
      expect(after).toEqual([{ val: 20 }]);
    });
    expect(rec.sent).toHaveLength(2);
    expect(rec.sent[0]).toMatch(/^WITH _b0 AS MATERIALIZED \(/);
    expect(rec.sent[0]).toContain('UPDATE txb_order');
    expect(rec.sent[1]).toMatch(/^SELECT val FROM txb_order/);

    rec.sent.length = 0;
    await rec.client.transaction(async (tx) => {
      const batched = withPostgresTransactionBatching(tx);
      const [updated, side] = await Promise.all([
        batched.run(sql`UPDATE txb_order SET val = ${30} WHERE id = ${'k1'}`),
        batched.query(
          sql<{ note: string }>`SELECT note FROM txb_side WHERE id = ${'n1'}`
        ),
      ]);
      expect(updated.changes).toBe(1);
      expect(side).toEqual([{ note: 'ok' }]);
    });
    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toMatch(/^WITH _w0 AS \(/);
    expect(rec.sent[0]).toContain('_b1 AS MATERIALIZED');
  } finally {
    await sqlClient.disconnect();
  }
});

test('schedulePipelinedCommit flushes pending transaction batch before committing', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    await sqlClient.run(
      sql`CREATE TABLE txb_flush_a (id TEXT PRIMARY KEY, v INT NOT NULL)`
    );
    await sqlClient.run(
      sql`CREATE TABLE txb_flush_b (id TEXT PRIMARY KEY, v INT NOT NULL)`
    );
    await sqlClient.run(
      sql`INSERT INTO txb_flush_a (id, v) VALUES (${'dup'}, ${1})`
    );

    const events: string[] = [];
    const rec = recordingClient(sqlClient);
    const wrappedHook: SqlClient = {
      ...rec.client,
      query: (q) => {
        events.push('query');
        return rec.client.query(q);
      },
      run: (q) => {
        events.push('run');
        return rec.client.run(q);
      },
    };
    const hooked = attachPipelinedCommit(
      propagateRequestMeta(rec.client, wrappedHook),
      () => {
        events.push('commit');
      }
    );
    const batched = withPostgresTransactionBatching(hooked);
    const r = batched.query(
      sql<{ v: number }>`SELECT v FROM txb_flush_a WHERE id = ${'dup'}`
    );
    const w = batched.run(
      sql`INSERT INTO txb_flush_b (id, v) VALUES (${'x1'}, ${2})`
    );
    expect(schedulePipelinedCommit(batched)).toBe(true);
    expect(await r).toEqual([{ v: 1 }]);
    expect((await w).changes).toBe(1);
    expect(events).toEqual(['query', 'commit']);
  } finally {
    await sqlClient.disconnect();
  }
});

test('coalesced JSONB reads preserve the same key ordering as direct reads', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    await sqlClient.run(
      sql`CREATE TABLE txb_jsonb (id TEXT PRIMARY KEY, payload JSONB NOT NULL)`
    );
    await sqlClient.run(
      sql`INSERT INTO txb_jsonb (id, payload) VALUES (${'j1'}, ${JSON.stringify({ style: 'funEmoji', seed: 'abc' })}), (${'j2'}, ${JSON.stringify({ style: 'bottts', seed: 'xyz' })})`
    );
    const direct = await sqlClient.query(
      sql<{
        payload: unknown;
      }>`SELECT payload FROM txb_jsonb WHERE id = ${'j1'}`
    );
    let coalesced: unknown;
    await sqlClient.transaction(async (tx) => {
      const batched = withPostgresTransactionBatching(tx);
      const [first] = await Promise.all([
        batched.query(
          sql<{
            payload: unknown;
          }>`SELECT payload FROM txb_jsonb WHERE id = ${'j1'}`
        ),
        batched.query(
          sql<{
            payload: unknown;
          }>`SELECT payload FROM txb_jsonb WHERE id = ${'j2'}`
        ),
      ]);
      coalesced = first[0]?.payload;
    });
    expect(JSON.stringify(coalesced)).toBe(JSON.stringify(direct[0]?.payload));
  } finally {
    await sqlClient.disconnect();
  }
});

test('errors in a combined transaction batch reject all waiters without retrying individually', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    const rec = recordingClient(sqlClient);
    await rec.client.transaction(async (tx) => {
      const txBatched = withPostgresTransactionBatching(tx);
      await txBatched.run(raw('SAVEPOINT txb_sp'));
      const [readP, writeP] = [
        txBatched.query(
          sql<{ v: number }>`SELECT v FROM txb_flush_b WHERE id = ${'x1'}`
        ),
        txBatched.run(
          sql`INSERT INTO txb_flush_a (id, v) VALUES (${'dup'}, ${99})`
        ),
      ];
      const settled = await Promise.allSettled([readP, writeP]);
      expect(settled[0]?.status).toBe('rejected');
      expect(settled[1]?.status).toBe('rejected');
      await txBatched.run(raw('ROLLBACK TO SAVEPOINT txb_sp'));
    });
  } finally {
    await sqlClient.disconnect();
  }
});

async function seedOutboxLikeTables(sqlClient: SqlClient): Promise<void> {
  await sqlClient.run(
    sql`CREATE TABLE txb_games (id TEXT PRIMARY KEY, rev INT NOT NULL)`
  );
  await sqlClient.run(
    sql`CREATE TABLE txb_events (id TEXT PRIMARY KEY, kind TEXT NOT NULL)`
  );
  await sqlClient.run(
    sql`CREATE TABLE txb_subs (id TEXT NOT NULL, kind TEXT NOT NULL)`
  );
  await sqlClient.run(
    sql`CREATE TABLE txb_deliveries (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, consumer_id TEXT NOT NULL, UNIQUE (event_id, consumer_id))`
  );
  await sqlClient.run(
    sql`INSERT INTO txb_games (id, rev) VALUES (${'g1'}, ${1})`
  );
  await sqlClient.run(
    sql`INSERT INTO txb_subs (id, kind) VALUES (${'c1'}, ${'move'}), (${'c2'}, ${'notice'})`
  );
}

function sendOutboxLikeEvent(tx: SqlClient, id: string, kind: string) {
  return Promise.all([
    tx.run(sql`
      INSERT INTO txb_events (id, kind)
      VALUES (${id}, ${kind})
      ON CONFLICT (id) DO NOTHING
    `),
    tx.query(sql<{ id: string }>`
      INSERT INTO txb_deliveries (id, event_id, consumer_id)
      WITH consumers AS (
        SELECT id AS consumer FROM txb_subs WHERE kind = ${kind}
      )
      SELECT ${`${id}:`} || s.consumer, ${id}, s.consumer
        FROM consumers s
      ON CONFLICT (event_id, consumer_id) DO NOTHING
      RETURNING id
    `),
  ]);
}

test('multiple INSERT ON CONFLICT DO NOTHING writes to the same table coalesce with disjoint writes and preserve duplicate-key semantics', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    await seedOutboxLikeTables(sqlClient);
    const rec = recordingClient(sqlClient);
    await rec.client.transaction(async (tx) => {
      const batched = withPostgresTransactionBatching(tx);
      expect(isPostgresTransactionBatched(batched)).toBe(true);
      expect(withPostgresTransactionBatching(batched)).toBe(batched);
      const [upd, first, second, duplicate] = await Promise.all([
        batched.run(sql`UPDATE txb_games SET rev = rev + 1 WHERE id = ${'g1'}`),
        sendOutboxLikeEvent(batched, 'e1', 'move'),
        sendOutboxLikeEvent(batched, 'e2', 'notice'),
        sendOutboxLikeEvent(batched, 'e1', 'move'),
      ]);
      expect(upd.changes).toBe(1);
      expect(first[0].changes).toBe(1);
      expect(first[1]).toEqual([{ id: 'e1:c1' }]);
      expect(second[0].changes).toBe(1);
      expect(second[1]).toEqual([{ id: 'e2:c2' }]);
      expect(duplicate[0].changes).toBe(0);
      expect(duplicate[1]).toEqual([]);
    });

    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toContain('UPDATE txb_games');
    expect(rec.sent[0]).toContain('INSERT INTO txb_events');
    expect(rec.sent[0]).toContain('INSERT INTO txb_deliveries');
  } finally {
    await sqlClient.disconnect();
  }
});

test('ON CONFLICT DO UPDATE, self-reading INSERT, and post-insert SELECT still split across statements', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    await sqlClient.run(
      sql`CREATE TABLE txb_upsert (id TEXT PRIMARY KEY, val INT NOT NULL)`
    );
    const rec = recordingClient(sqlClient);
    await rec.client.transaction(async (tx) => {
      const batched = withPostgresTransactionBatching(tx);
      await Promise.all([
        batched.run(sql`
          INSERT INTO txb_upsert (id, val) VALUES (${'u1'}, ${1})
          ON CONFLICT (id) DO UPDATE SET val = excluded.val
        `),
        batched.run(sql`
          INSERT INTO txb_upsert (id, val) VALUES (${'u1'}, ${2})
          ON CONFLICT (id) DO UPDATE SET val = excluded.val
        `),
      ]);
    });
    expect(rec.sent).toHaveLength(2);

    rec.sent.length = 0;
    await rec.client.transaction(async (tx) => {
      const batched = withPostgresTransactionBatching(tx);
      const [inserted, readAfter] = await Promise.all([
        batched.run(sql`
          INSERT INTO txb_upsert (id, val) VALUES (${'u2'}, ${9})
          ON CONFLICT (id) DO NOTHING
        `),
        batched.query(
          sql<{ val: number }>`SELECT val FROM txb_upsert WHERE id = ${'u2'}`
        ),
      ]);
      expect(inserted.changes).toBe(1);
      expect(readAfter).toEqual([{ val: 9 }]);
    });
    expect(rec.sent).toHaveLength(2);
  } finally {
    await sqlClient.disconnect();
  }
});

test('self-reading INSERT splits while 10 append-only INSERTs coalesce into one statement', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    const rec = recordingClient(sqlClient);
    await rec.client.transaction(async (tx) => {
      const batched = withPostgresTransactionBatching(tx);
      const [inserted, copied] = await Promise.all([
        batched.run(sql`
          INSERT INTO txb_upsert (id, val) VALUES (${'u3'}, ${15})
          ON CONFLICT (id) DO NOTHING
        `),
        batched.run(sql`
          INSERT INTO txb_upsert (id, val)
          SELECT ${'u3-copy'}, val FROM txb_upsert WHERE id = ${'u3'}
          ON CONFLICT (id) DO NOTHING
        `),
      ]);
      expect(inserted.changes).toBe(1);
      expect(copied.changes).toBe(1);
    });
    expect(rec.sent).toHaveLength(2);

    rec.sent.length = 0;
    await rec.client.transaction(async (tx) => {
      const batched = withPostgresTransactionBatching(tx);
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          batched.run(sql`
            INSERT INTO txb_upsert (id, val)
            VALUES (${`bulk-${String(idx)}`}, ${idx})
            ON CONFLICT (id) DO NOTHING
          `)
        )
      );
      expect(results.every((r) => r.changes === 1)).toBe(true);
    });
    expect(rec.sent).toHaveLength(1);
  } finally {
    await sqlClient.disconnect();
  }
});
