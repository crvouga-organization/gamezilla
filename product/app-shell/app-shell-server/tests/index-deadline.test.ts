import { expect, test } from 'bun:test';
import { IndexTimeoutResetError } from '@platform/db-indexes-postgres-shared/index-timeout';
import { fingerprintSql } from '@platform/db-indexes-shared/fingerprint';
import { parseWithNodeSqlParser } from '@platform/db-indexes-shared/parse-node-sql';
import type { DbPort } from '@platform/db-indexes-shared/types';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql, { ident } from '@platform/sql-shared/sql';
import { migrationDeadline } from '@product/app-shell-server/index-deadline';
import {
  RETIRED_DECLARED_INDEX_NAMES,
  reconcilePostgres,
  reconcileWorkloadIndexesWhenDue,
} from '@product/app-shell-server/reconcile-postgres';
import { runMigrateIndexReconcile } from '@product/app-shell-server/run-migrate-index-reconcile';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const logger = createNoopLogger();

test('release epoch reserves time to disconnect, never expands the migration limit and fails closed', () => {
  const clock = { now: () => 100_000 };
  expect(migrationDeadline(clock, '200')).toBe(195_000);
  expect(migrationDeadline(clock, '999999')).toBe(migrationDeadline(clock));
  for (const value of ['0', '100', '105', '', '12e8', '9007199254741'])
    expect(() => migrationDeadline(clock, value)).toThrow();
});

function rounds(
  execute: DbPort['execute'],
  releaseReconcileLease: DbPort['releaseReconcileLease']
) {
  const db: DbPort = {
    introspectIndexes: async () => [],
    introspectTables: async () => [{ name: 'notes', estimatedRows: 0 }],
    readIndexUsage: async () => [],
    readOwnedMeta: async () => [],
    writeOwnedMeta: async () => {},
    evaluateCandidates: async () => [],
    parseStatement: (statement) =>
      parseWithNodeSqlParser(statement, 'PostgreSQL'),
    holdReconcileLease: async () => true,
    releaseReconcileLease,
    execute,
  };
  const statements = [
    'SELECT id FROM notes WHERE user_id = $1',
    'SELECT id FROM notes WHERE topic = $1',
  ].map((sql, index) => ({
    sql,
    index,
    weight: 1,
    fingerprint: fingerprintSql(sql),
  }));
  return {
    db,
    manifest: {
      version: 1 as const,
      queries: [{ name: 'notes', hydrates: ['notes'], statements }],
    },
    logger,
    leaseOwner: 'migration-test',
  };
}

test('deferred index builds retain the same absolute deadline on the next round', async () => {
  let now = 1000;
  let releases = 0;
  const deadlines: number[] = [];
  const args = rounds(
    async (_, deadline) => {
      deadlines.push(deadline);
      now += 5000;
      return { status: deadlines.length === 2 ? 'deferred' : 'ok' };
    },
    async () => {
      releases++;
    }
  );
  await runMigrateIndexReconcile({
    ...args,
    clock: { now: () => now },
    deadlineMs: 100_000,
    deadlineAt: 80_000,
  });
  expect(releases).toBe(2);
  expect(deadlines).toEqual([80_000, 80_000, 80_000, 80_000]);
});

test('expiration during lease cleanup prevents a new round after partial progress', async () => {
  let now = 1000;
  let calls = 0;
  let releases = 0;
  const args = rounds(
    async () => ({ status: ++calls === 2 ? 'deferred' : 'ok' }),
    async () => {
      releases++;
      now += 60_000;
    }
  );
  await expect(
    runMigrateIndexReconcile({
      ...args,
      clock: { now: () => now },
      deadlineMs: 60_000,
    })
  ).rejects.toThrow('migration deadline expired');
  expect(calls).toBe(2);
  expect(releases).toBe(1);
});

test('a reset crash after earlier progress stops reconciliation even when releasing the lease fails', async () => {
  let calls = 0;
  let releases = 0;
  const args = rounds(
    async () => {
      if (++calls === 2)
        return {
          status: 'crashed',
          reason: 'session timeout reset failed: statement_timeout',
        };
      return { status: 'ok' };
    },
    async () => {
      releases++;
      throw new Error('lock timeout');
    }
  );
  await expect(
    runMigrateIndexReconcile({ ...args, clock: { now: () => 0 } })
  ).rejects.toBeInstanceOf(IndexTimeoutResetError);
  expect(calls).toBe(2);
  expect(releases).toBe(1);
});

test('declared builds and retired drops run under bounded session timeouts and restore them', async () => {
  const dbScope = appPostgresDbScope();
  const { sqlClient } = createEmulatesPostgresSqlClient({ seed: 1, dbScope });
  const run = sqlClient.run.bind(sqlClient);
  let creates = 0;
  let drops = 0;
  const limits = () =>
    sqlClient.query(
      sql<{
        name: string;
        setting: string;
      }>`SELECT name, setting FROM pg_settings WHERE name IN ('lock_timeout','statement_timeout') ORDER BY name`
    );
  try {
    await run(sql`SET lock_timeout = '250'`);
    await run(sql`SET statement_timeout = '60000'`);
    await run(
      sql`CREATE TABLE retire_probe (id integer PRIMARY KEY, x integer)`
    );
    for (const name of RETIRED_DECLARED_INDEX_NAMES) {
      await run(sql`CREATE INDEX ${ident(name)} ON retire_probe (x)`);
    }
    const original = await limits();
    sqlClient.run = async (statement) => {
      if (/INDEX CONCURRENTLY/.test(statement.sql)) {
        if (statement.sql.startsWith('CREATE')) creates++;
        if (statement.sql.startsWith('DROP')) drops++;
        expect(await limits()).toEqual([
          { name: 'lock_timeout', setting: '250' },
          { name: 'statement_timeout', setting: '9000' },
        ]);
      }
      return run(statement);
    };
    await reconcilePostgres({
      sqlClient,
      dbScope,
      logger,
      clock: { now: () => 1000 },
      indexDeadline: 11_000,
      skipIndexReconcile: true,
    });
    expect(creates).toBeGreaterThan(0);
    expect(drops).toBe(RETIRED_DECLARED_INDEX_NAMES.length);
    expect(await limits()).toEqual(original);
  } finally {
    await sqlClient.disconnect();
  }
}, 30_000);

test('both release phases retire obsolete indexes even when their fingerprints are current', async () => {
  const dbScope = appPostgresDbScope();
  const { sqlClient } = createEmulatesPostgresSqlClient({ seed: 1, dbScope });
  const deps = {
    sqlClient,
    dbScope,
    logger,
    clock: { now: () => 1_717_200_000_000 },
    createId: () => 'split-index-reconcile',
  };
  const schema = () => reconcilePostgres({ ...deps, skipIndexReconcile: true });
  const indexes = () => reconcileWorkloadIndexesWhenDue(deps);
  const seed = () =>
    sqlClient.run(
      sql`CREATE INDEX ix_entity_store_4f779b6968bfb79a ON retire_probe (x)`
    );
  try {
    await sqlClient.run(
      sql`CREATE TABLE retire_probe (id integer PRIMARY KEY, x integer)`
    );
    await schema();
    expect(await indexes()).toBe('reconciled');
    const run = sqlClient.run.bind(sqlClient);
    const drops: string[] = [];
    sqlClient.run = async (statement) => {
      if (statement.sql.startsWith('DROP INDEX')) drops.push(statement.sql);
      return run(statement);
    };
    await seed();
    await schema();
    expect(drops).toHaveLength(1);
    await seed();
    expect(await indexes()).toBe('unchanged');
    expect(drops).toHaveLength(2);
    await schema();
    expect(await indexes()).toBe('unchanged');
    expect(drops).toHaveLength(2);
  } finally {
    await sqlClient.disconnect();
  }
}, 30_000);
