import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import {
  type EnsurePgStatStatementsDb,
  resetPgStatStatements,
} from '@product/app-shell-server/ensure-pg-stat-statements';

test('resets pg_stat_statements when the extension is installed in public', async () => {
  const executed: string[] = [];
  const db: EnsurePgStatStatementsDb = {
    query: (statement) => {
      executed.push(statement.sql.trim());
      return Promise.resolve([{ present: true }]);
    },
    run: (statement) => {
      executed.push(statement.sql.trim());
      return Promise.resolve();
    },
  };

  expect(
    await resetPgStatStatements({
      sqlClient: db,
      dbScope: createPostgresDbScope('public'),
      logger: createNoopLogger(),
    })
  ).toBe(true);
  expect(
    executed.some((text) => text.includes('pg_stat_statements_reset'))
  ).toBe(true);
});

test('skips the stats reset when pg_stat_statements is not preloaded', async () => {
  const executed: string[] = [];
  const db: EnsurePgStatStatementsDb = {
    query: (statement) => {
      executed.push(statement.sql.trim());
      if (statement.sql.includes('shared_preload_libraries')) {
        return Promise.resolve([{ present: false }]);
      }
      return Promise.resolve([{ present: true }]);
    },
    run: (statement) => {
      executed.push(statement.sql.trim());
      return Promise.resolve();
    },
  };

  expect(
    await resetPgStatStatements({
      sqlClient: db,
      dbScope: createPostgresDbScope('public'),
      logger: createNoopLogger(),
    })
  ).toBe(false);
  expect(
    executed.some((text) => text.includes('pg_stat_statements_reset'))
  ).toBe(false);
});

test('skips the stats reset when pg_stat_statements is absent', async () => {
  const executed: string[] = [];
  const db: EnsurePgStatStatementsDb = {
    query: (statement) => {
      executed.push(statement.sql.trim());
      return Promise.resolve([{ present: false }]);
    },
    run: (statement) => {
      executed.push(statement.sql.trim());
      return Promise.resolve();
    },
  };

  expect(
    await resetPgStatStatements({
      sqlClient: db,
      dbScope: createPostgresDbScope('public'),
      logger: createNoopLogger(),
    })
  ).toBe(false);
  expect(
    executed.some((text) => text.includes('pg_stat_statements_reset'))
  ).toBe(false);
});
