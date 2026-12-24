import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { withPostgresTransactionBatching } from '@pkgs/sql-client-postgres-server-ts/batch-postgres-tx';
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
