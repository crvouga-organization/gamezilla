// @io-wall-ok clock timers
import { expect } from 'bun:test';
import { lstatSync } from 'node:fs';
import { wallClock } from '@platform/clock-shared/wall';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { ident, type Sql } from '@platform/sql-shared/sql';
import { declaredIndexClient } from '@product/app-shell-server/index-deadline';
import {
  RETIRED_DECLARED_INDEX_NAMES,
  reconcilePostgres,
} from '@product/app-shell-server/reconcile-postgres';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

async function open(root: string) {
  const { sqlClient } = await openPgClient({
    connectionString:
      'postgresql://drill@' +
      encodeURIComponent(root) +
      ':5432/index_safety?sslmode=disable',
    dbScope: appPostgresDbScope(),
    clientOptions: { connectionTimeoutMillis: 3000, query_timeout: 8000 },
  });
  try {
    const location = await sqlClient.query<{
      dir: string;
      socket: string;
    }>(sql`SELECT dir, socket FROM drill_session`);
    expect(location).toEqual([{ dir: root + '/recovered', socket: root }]);
    return { sqlClient, [Symbol.asyncDispose]: () => sqlClient.disconnect() };
  } catch (error) {
    await sqlClient.disconnect();
    throw error;
  }
}

async function session(client: SqlClient) {
  const [row] = await client.query<{
    pid: number;
    lock_ms: number;
    statement_ms: number;
  }>(sql`SELECT pid, lock_ms, statement_ms FROM drill_session`);
  if (!row) throw new Error('missing migration session');
  return row;
}

async function contend(
  owner: SqlClient,
  blocker: SqlClient,
  statement: Sql<unknown>,
  reason: RegExp
) {
  const before = await session(owner);
  expect((await session(blocker)).pid).not.toBe(before.pid);
  const elapsed = await blocker.transaction(async (tx) => {
    await tx.run(sql`LOCK TABLE index_probe IN SHARE UPDATE EXCLUSIVE MODE`);
    const start = wallClock.now();
    const bounded = declaredIndexClient(owner, wallClock, start + 7000);
    await expect(bounded.run(statement)).rejects.toThrow(reason);
    return wallClock.now() - start;
  });
  expect(elapsed).toBeLessThan(5000);
  expect(await session(owner)).toEqual(before);
  return elapsed;
}

async function verifyContention(owner: SqlClient, blocker: SqlClient) {
  await owner.run(
    sql`CREATE TABLE index_probe (id integer PRIMARY KEY, payload text)`
  );
  const create = sql`CREATE INDEX CONCURRENTLY index_probe_payload ON index_probe(payload)`;
  const drop = sql`DROP INDEX CONCURRENTLY index_probe_payload`;
  await owner.run(sql`SET lock_timeout = '0'`);
  await owner.run(sql`SET statement_timeout = '1min'`);
  const createMs = await contend(owner, blocker, create, /lock timeout/i);
  await owner.run(sql`SET statement_timeout = '150ms'`);
  const statementMs = await contend(
    owner,
    blocker,
    create,
    /statement timeout/i
  );
  await owner.run(sql`SET statement_timeout = '1min'`);
  await owner.run(sql`SET lock_timeout = '125ms'`);
  const before = await session(owner);
  const bounded = declaredIndexClient(
    owner,
    wallClock,
    wallClock.now() + 10000
  );
  await bounded.run(create);
  expect(await session(owner)).toEqual(before);
  const dropMs = await contend(owner, blocker, drop, /lock timeout/i);
  expect(dropMs).toBeLessThan(1500);
  await bounded.run(drop);
  expect(await session(owner)).toEqual(before);
  expect(
    await owner.query<{ name: string }>(
      sql`SELECT indexname AS name FROM pg_indexes WHERE indexname='index_probe_payload'`
    )
  ).toEqual([]);
  return { createMs, statementMs, dropMs };
}

async function catalog(client: SqlClient) {
  const rows = await client.query<{
    oid: number;
    name: string;
    valid: boolean;
  }>(sql`SELECT oid, name, valid FROM drill_indexes ORDER BY name`);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((row) => row.valid)).toBe(true);
  return rows;
}

async function verifyApplication(client: SqlClient) {
  await client.run(sql`SET lock_timeout = '250ms'`);
  await client.run(sql`SET statement_timeout = '2min'`);
  for (const name of RETIRED_DECLARED_INDEX_NAMES) {
    await client.run(sql`CREATE INDEX ${ident(name)} ON index_probe(payload)`);
  }
  const before = await session(client);
  const run = client.run.bind(client);
  const counts = { declared: 0, workload: 0, retired: 0 };
  const deps = {
    sqlClient: client,
    dbScope: appPostgresDbScope(),
    logger: createNoopLogger(),
    clock: wallClock,
    createId: () => 'native-index-drill',
    reuseRecentIndexReconcile: true,
    indexDeadline: wallClock.now() + 45000,
  };
  client.run = async (statement) => {
    if (/^(CREATE|DROP) (UNIQUE )?INDEX /i.test(statement.sql)) {
      expect(statement.sql).toContain('INDEX CONCURRENTLY');
      const active = await session(client);
      expect(active.pid).toBe(before.pid);
      expect(active.lock_ms).toBe(250);
      expect(active.statement_ms).toBeGreaterThan(0);
      expect(active.statement_ms).toBeLessThan(45000);
      if (statement.sql.startsWith('DROP')) counts.retired++;
      else if (statement.sql.includes('"autoidx_')) counts.workload++;
      else counts.declared++;
    }
    return run(statement);
  };
  await reconcilePostgres(deps);
  expect(await session(client)).toEqual(before);
  expect(counts.declared).toBeGreaterThan(0);
  expect(counts.workload).toBeGreaterThan(0);
  expect(counts.retired).toBe(RETIRED_DECLARED_INDEX_NAMES.length);
  const first = { ...counts };
  counts.declared = 0;
  counts.workload = 0;
  counts.retired = 0;
  const built = await catalog(client);
  await reconcilePostgres(deps);
  expect(await catalog(client)).toEqual(built);
  expect(await session(client)).toEqual(before);
  const secondPass = counts.declared + counts.workload + counts.retired;
  expect(secondPass).toBe(0);
  return { ...first, secondPass };
}

async function verify(root: string | undefined) {
  if (!root || !/^\/tmp\/pg-drill-[A-Za-z0-9]+$/.test(root))
    throw new Error('Expected a private PostgreSQL scratch directory');
  const dir = lstatSync(root);
  expect(dir.isDirectory()).toBe(true);
  expect(dir.mode & 0o077).toBe(0);
  await using owner = await open(root);
  await using blocker = await open(root);
  const timings = await verifyContention(owner.sqlClient, blocker.sqlClient);
  const counts = await verifyApplication(owner.sqlClient);
  process.stdout.write(
    'PostgreSQL index drill passed. ' +
      JSON.stringify({ ...timings, ...counts }) +
      '\n'
  );
}

if (import.meta.main) await verify(process.argv[2]);
