import { pgStatStatementsExtensionSql } from '@platform/db-schema-postgres-shared/emit';
import type { Logger } from '@platform/logger-shared/logger';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';

type PresentRow = { readonly present: boolean | string };

export type EnsurePgStatStatementsDb = {
  query(statement: Sql<PresentRow>): Promise<PresentRow[]>;
  run(statement: Sql<void>): Promise<unknown>;
};

export type EnsurePgStatStatementsDeps = {
  readonly sqlClient: EnsurePgStatStatementsDb;
  readonly dbScope: PostgresDbScope;
  readonly logger: Logger;
};

function isPresent(value: boolean | string | undefined): boolean {
  return value === true || value === 't' || value === 'true';
}

export async function ensurePgStatStatements(
  deps: EnsurePgStatStatementsDeps
): Promise<void> {
  if (deps.dbScope.schema !== 'public') return;
  const installed = await deps.sqlClient.query(sql<PresentRow>`
    SELECT EXISTS (
      SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements'
    ) AS present
  `);
  if (isPresent(installed[0]?.present)) return;
  const available = await deps.sqlClient.query(sql<PresentRow>`
    SELECT EXISTS (
      SELECT 1 FROM pg_available_extensions WHERE name = 'pg_stat_statements'
    ) AS present
  `);
  if (!isPresent(available[0]?.present)) {
    deps.logger.info('pg_stat_statements extension is not available; skipping');
    return;
  }
  try {
    await deps.sqlClient.run(pgStatStatementsExtensionSql());
    deps.logger.info('enabled pg_stat_statements extension in public');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    deps.logger.warn('failed to enable pg_stat_statements extension', {
      error: detail,
    });
  }
}

function isPgStatStatementsNotPreloaded(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? error.code : undefined;
  const message =
    error instanceof Error
      ? error.message
      : 'message' in error && typeof error.message === 'string'
        ? error.message
        : '';
  return (
    code === '55000' ||
    message.includes('pg_stat_statements must be loaded via')
  );
}

export async function resetPgStatStatements(
  deps: EnsurePgStatStatementsDeps
): Promise<boolean> {
  if (deps.dbScope.schema !== 'public') return false;
  const installed = await deps.sqlClient.query(sql<PresentRow>`
    SELECT EXISTS (
      SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements'
    ) AS present
  `);
  if (!isPresent(installed[0]?.present)) {
    deps.logger.info('pg_stat_statements is absent; skipping stats reset');
    return false;
  }
  try {
    await deps.sqlClient.run(sql`SELECT pg_stat_statements_reset()`);
  } catch (error) {
    if (isPgStatStatementsNotPreloaded(error)) {
      deps.logger.info(
        'pg_stat_statements is not preloaded; skipping stats reset'
      );
      return false;
    }
    throw error;
  }
  deps.logger.info(
    'reset pg_stat_statements for the hourly performance window'
  );
  return true;
}
