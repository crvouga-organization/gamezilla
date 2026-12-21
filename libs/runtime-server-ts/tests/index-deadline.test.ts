import { expect, test } from 'bun:test';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { migrationDeadline } from '@libs/runtime-server-ts/index-deadline';
import {
  RETIRED_DECLARED_INDEX_NAMES,
  reconcilePostgres,
} from '@libs/runtime-server-ts/reconcile-postgres';
import { runMigrateIndexReconcile } from '@libs/runtime-server-ts/run-migrate-index-reconcile';
import { IndexTimeoutResetError } from '@pkgs/db-indexes-postgres-shared-ts/index-timeout';
import { fingerprintSql } from '@pkgs/db-indexes-root-shared-ts/fingerprint';
import { parseWithNodeSqlParser } from '@pkgs/db-indexes-root-shared-ts/parse-node-sql';
import type { DbPort } from '@pkgs/db-indexes-root-shared-ts/types';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { createEmulatesPostgresSqlClient } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import sql from '@pkgs/sql-root-shared-ts/sql';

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
    introspectIndexes: () => Promise.resolve([]),
    introspectTables: () =>
      Promise.resolve([{ name: 'notes', estimatedRows: 0 }]),
    readIndexUsage: () => Promise.resolve([]),
    readOwnedMeta: () => Promise.resolve([]),
    writeOwnedMeta: () => Promise.resolve(),
    evaluateCandidates: () => Promise.resolve([]),
    parseStatement: (statement) =>
      parseWithNodeSqlParser(statement, 'PostgreSQL'),
    holdReconcileLease: () => Promise.resolve(true),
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
    (_, deadline) =>
      new Promise((resolve) => {
        deadlines.push(deadline);
        now += 5000;
        resolve({
          status: deadlines.length === 2 ? 'deferred' : 'ok',
        });
      }),
    () =>
      new Promise<void>((resolve) => {
        releases++;

        resolve();
      })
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
    () => Promise.resolve({ status: ++calls === 2 ? 'deferred' : 'ok' }),
    () =>
      new Promise<void>((resolve) => {
        releases++;
        now += 60_000;

        resolve();
      })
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
    () =>
      new Promise((resolve) => {
        if (++calls === 2) {
          resolve({
            status: 'crashed',
            reason: 'session timeout reset failed: statement_timeout',
          });
          return;
        }
        resolve({ status: 'ok' });
      }),
    () =>
      new Promise<never>(() => {
        releases++;
        throw new Error('lock timeout');
      })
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
    const original = await limits();
    sqlClient.run = async (statement) => {
      if (statement.sql.includes('INDEX CONCURRENTLY')) {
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
