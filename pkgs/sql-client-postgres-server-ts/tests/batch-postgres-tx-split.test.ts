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
import sql from '@pkgs/sql-root-shared-ts/sql';

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-tx-split-')),
});

afterAll(async () => {
  await pg.stop();
});

function trackConcurrencyClient(sqlClient: SqlClient) {
  let active = 0;
  let maxActive = 0;
  const events: string[] = [];
  const wrap = async <T>(kind: string, work: () => Promise<T>): Promise<T> => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    events.push(`start:${kind}`);
    try {
      return await work();
    } finally {
      events.push(`end:${kind}`);
      active -= 1;
    }
  };
  const tracked: SqlClient = {
    connect: () => sqlClient.connect(),
    disconnect: () => sqlClient.disconnect(),
    prepare: (q) => sqlClient.prepare(q),
    transaction: (fn, mode) => sqlClient.transaction(fn, mode),
    query: (q) => wrap('query', () => sqlClient.query(q)),
    run: (q) => wrap('run', () => sqlClient.run(q)),
  };
  return {
    client: attachPipelinedCommit(
      propagateRequestMeta(sqlClient, tracked),
      () => {
        events.push('commit');
      }
    ),
    events,
    maxActive: () => maxActive,
  };
}

test('split transaction chunks run sequentially without overlap and defer pipelined commit until the final chunk dispatches', async () => {
  const { sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
  });
  try {
    await sqlClient.run(
      sql`CREATE TABLE txb_seq (id TEXT PRIMARY KEY, val INT NOT NULL)`
    );
    const tracked = trackConcurrencyClient(sqlClient);
    const batched = withPostgresTransactionBatching(tracked.client, {
      inTransaction: true,
    });
    const first = batched.run(
      sql`INSERT INTO txb_seq (id, val) VALUES (${'s1'}, ${1}) ON CONFLICT (id) DO UPDATE SET val = excluded.val`
    );
    const second = batched.run(
      sql`INSERT INTO txb_seq (id, val) VALUES (${'s1'}, ${2}) ON CONFLICT (id) DO UPDATE SET val = excluded.val`
    );
    expect(schedulePipelinedCommit(batched)).toBe(true);
    await Promise.all([first, second]);

    expect(tracked.maxActive()).toBe(1);
    expect(tracked.events).toEqual([
      'start:run',
      'end:run',
      'start:run',
      'commit',
      'end:run',
    ]);
  } finally {
    await sqlClient.disconnect();
  }
});

test('inTransaction split wave short-circuits remaining chunks and skips commit when an earlier chunk fails', async () => {
  const conflict = Object.assign(
    new Error('could not serialize access due to concurrent update'),
    { code: '40001' }
  );
  let calls = 0;
  let commitScheduled = false;
  const fakePg: SqlClient & {
    readonly dbScope: ReturnType<typeof createPostgresDbScope>;
  } = {
    dbScope: createPostgresDbScope('public'),
    connect: async () => undefined,
    disconnect: async () => undefined,
    prepare: () => ({
      query: async () => [],
      run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    }),
    query: async () => {
      calls += 1;
      throw conflict;
    },
    run: async () => {
      calls += 1;
      throw conflict;
    },
    transaction: (fn) => fn(fakePg),
  };
  attachPipelinedCommit(fakePg, () => {
    commitScheduled = true;
  });
  const batched = withPostgresTransactionBatching(fakePg, {
    inTransaction: true,
  });
  const first = batched.run(
    sql`INSERT INTO txb_seq (id, val) VALUES (${'c1'}, ${1}) ON CONFLICT (id) DO UPDATE SET val = excluded.val`
  );
  const second = batched.run(
    sql`INSERT INTO txb_seq (id, val) VALUES (${'c1'}, ${2}) ON CONFLICT (id) DO UPDATE SET val = excluded.val`
  );
  schedulePipelinedCommit(batched);
  const settled = await Promise.allSettled([first, second]);

  expect(calls).toBe(1);
  expect(commitScheduled).toBe(false);
  expect(settled[0]).toEqual({ status: 'rejected', reason: conflict });
  expect(settled[1]).toEqual({ status: 'rejected', reason: conflict });
});
