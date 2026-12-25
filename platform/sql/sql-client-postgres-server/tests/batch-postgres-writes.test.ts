import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import {
  isCoalescableWrite,
  withPostgresWriteBatching,
} from '@pkgs/sql-client-postgres-server-ts/batch-postgres-writes';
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
  dataDir: mkdtempSync(join(tmpdir(), 'pg-write-batch-')),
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
    transaction: (fn, mode) => inner.transaction(fn, mode),
  };
  return {
    client: propagateRequestMeta(inner, wrapped),
    sent,
  };
}

test('withPostgresWriteBatching returns non-Postgres clients unchanged and rejects unsafe SQL', () => {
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
  expect(withPostgresWriteBatching(sqliteLike)).toBe(sqliteLike);
  expect(isCoalescableWrite(sql`SELECT 1`, 'query')).toBe(false);
  expect(isCoalescableWrite(raw('SAVEPOINT s1'), 'run')).toBe(false);
  expect(
    isCoalescableWrite(sql`INSERT INTO a (id) VALUES (${'1'})`, 'query')
  ).toBe(false);
  expect(
    isCoalescableWrite(sql`INSERT INTO a (id) VALUES (${'1'})`, 'run')
  ).toBe(true);
  expect(
    isCoalescableWrite(
      sql`INSERT INTO a (id) VALUES (${'1'}) RETURNING id`,
      'query'
    )
  ).toBe(true);
  expect(
    isCoalescableWrite(
      sql`UPDATE a SET x = ${1} FROM b, c WHERE a.id = b.id`,
      'run'
    )
  ).toBe(false);
  expect(isCoalescableWrite(sql`UPDATE a SET n = nextval('seq')`, 'run')).toBe(
    false
  );
});

test('disjoint concurrent writes coalesce into one Postgres WITH statement with exact rows, changes, and timestamps', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    await sqlClient.run(
      sql`CREATE TABLE wb_alpha (id TEXT PRIMARY KEY, label TEXT, created_at TIMESTAMPTZ NOT NULL)`
    );
    await sqlClient.run(
      sql`CREATE TABLE wb_beta (id TEXT PRIMARY KEY, count INT NOT NULL)`
    );
    await sqlClient.run(
      sql`CREATE TABLE wb_gamma (id TEXT PRIMARY KEY, tag TEXT NOT NULL)`
    );

    const rec = recordingClient(sqlClient);
    const batched = withPostgresWriteBatching(rec.client);
    const createdAt = new Date('2026-12-24T01:00:00.000Z');

    const [alphaRows, betaRes, gammaRows] = await Promise.all([
      batched.query(sql<{ id: string; label: string; created_at: Date }>`
        INSERT INTO wb_alpha (id, label, created_at)
        VALUES (${'a1'}, ${'first'}, ${createdAt})
        RETURNING id, label, created_at
      `),
      batched.run(sql`
        INSERT INTO wb_beta (id, count)
        VALUES (${'b1'}, ${7}), (${'b2'}, ${9})
      `),
      batched.query(sql<{ id: string; tag: string }>`
        INSERT INTO wb_gamma (id, tag)
        WITH tags AS (SELECT ${'g1'} AS id, ${'t1'} AS tag)
        SELECT id, tag FROM tags
        ON CONFLICT (id) DO NOTHING
        RETURNING id, tag
      `),
    ]);

    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toMatch(/^WITH _w0 AS \(/);
    expect(alphaRows).toHaveLength(1);
    expect(alphaRows[0]?.id).toBe('a1');
    expect(Object.prototype.toString.call(alphaRows[0]?.created_at)).toBe(
      '[object Date]'
    );
    expect(alphaRows[0]?.created_at.toISOString()).toBe(
      createdAt.toISOString()
    );
    expect(betaRes).toEqual({ changes: 2, lastInsertRowid: 0 });
    expect(gammaRows).toEqual([{ id: 'g1', tag: 't1' }]);
  } finally {
    await sqlClient.disconnect();
  }
});

test('same-table writes split into ordered statements and reads flush pending writes first', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    await sqlClient.run(
      sql`CREATE TABLE wb_ordered (id TEXT PRIMARY KEY, val INT NOT NULL)`
    );
    await sqlClient.run(
      sql`CREATE TABLE wb_side (id TEXT PRIMARY KEY, note TEXT NOT NULL)`
    );

    const rec = recordingClient(sqlClient);
    const batched = withPostgresWriteBatching(rec.client);

    const [ins, upd, side] = await Promise.all([
      batched.run(sql`INSERT INTO wb_ordered (id, val) VALUES (${'k1'}, ${1})`),
      batched.run(sql`UPDATE wb_ordered SET val = val + 1 WHERE id = ${'k1'}`),
      batched.run(
        sql`INSERT INTO wb_side (id, note) VALUES (${'s1'}, ${'ok'})`
      ),
    ]);

    expect(ins.changes).toBe(1);
    expect(upd.changes).toBe(1);
    expect(side.changes).toBe(1);
    expect(rec.sent).toHaveLength(2);
    expect(rec.sent[0]).toContain('INSERT INTO wb_ordered');
    expect(rec.sent[1]).toContain('UPDATE wb_ordered');
    expect(rec.sent[1]).toContain('INSERT INTO wb_side');

    rec.sent.length = 0;
    const writeP = batched.run(
      sql`UPDATE wb_ordered SET val = ${42} WHERE id = ${'k1'}`
    );
    const readP = batched.query(
      sql<{ val: number }>`SELECT val FROM wb_ordered WHERE id = ${'k1'}`
    );
    const [, rows] = await Promise.all([writeP, readP]);
    expect(rows).toEqual([{ val: 42 }]);
    expect(rec.sent).toHaveLength(2);
  } finally {
    await sqlClient.disconnect();
  }
});

test('schedulePipelinedCommit synchronously flushes queued writes before committing and errors reject all callers without retrying', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
    clientOptions: { pipeline: true },
  });
  try {
    await sqlClient.run(sql`CREATE TABLE wb_commit_a (id TEXT PRIMARY KEY)`);
    await sqlClient.run(sql`CREATE TABLE wb_commit_b (id TEXT PRIMARY KEY)`);

    const events: string[] = [];
    await sqlClient.transaction(async (tx) => {
      const rec = recordingClient(tx);
      const hooked = attachPipelinedCommit(rec.client, () => {
        events.push(`commit:after-${String(rec.sent.length)}`);
        schedulePipelinedCommit(tx);
      });
      const batched = withPostgresWriteBatching(hooked);
      const a = batched.run(
        sql`INSERT INTO wb_commit_a (id) VALUES (${'ok-1'})`
      );
      const b = batched.run(
        sql`INSERT INTO wb_commit_b (id) VALUES (${'ok-1'})`
      );
      expect(schedulePipelinedCommit(batched)).toBe(true);
      await Promise.all([a, b]);
      expect(rec.sent).toHaveLength(1);
      expect(events).toEqual(['commit:after-1']);
    }, 'serializable-pipelined-begin');

    const [aCount] = await sqlClient.query(
      sql<{ n: number }>`SELECT count(*)::int AS n FROM wb_commit_a`
    );
    const [bCount] = await sqlClient.query(
      sql<{ n: number }>`SELECT count(*)::int AS n FROM wb_commit_b`
    );
    expect(aCount).toEqual({ n: 1 });
    expect(bCount).toEqual({ n: 1 });

    const recFail = recordingClient(sqlClient);
    const batchedFail = withPostgresWriteBatching(recFail.client);
    const p1 = batchedFail.run(
      sql`INSERT INTO wb_commit_a (id) VALUES (${'ok-1'})`
    );
    const p2 = batchedFail.run(
      sql`INSERT INTO wb_commit_b (id) VALUES (${'ok-2'})`
    );
    await expect(Promise.all([p1, p2])).rejects.toThrow();
    expect(recFail.sent).toHaveLength(1);
    const [bAfterFail] = await sqlClient.query(
      sql<{ n: number }>`SELECT count(*)::int AS n FROM wb_commit_b`
    );
    expect(bAfterFail).toEqual({ n: 1 });
  } finally {
    await sqlClient.disconnect();
  }
});
