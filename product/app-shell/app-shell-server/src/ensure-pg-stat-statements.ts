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

async function isPgStatStatementsInstalled(
  db: EnsurePgStatStatementsDb
): Promise<boolean> {
  const installed = await db.query(sql<PresentRow>`
    SELECT EXISTS (
      SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements'
    ) AS present
  `);
  return isPresent(installed[0]?.present);
}

async function isPgStatStatementsPreloaded(
  db: EnsurePgStatStatementsDb
): Promise<boolean> {
  const preloaded = await db.query(sql<PresentRow>`
    SELECT EXISTS (
      SELECT 1 FROM pg_settings
      WHERE name = 'shared_preload_libraries'
        AND setting LIKE '%pg_stat_statements%'
    ) AS present
  `);
  return isPresent(preloaded[0]?.present);
}

export async function ensurePgStatStatements(
  deps: EnsurePgStatStatementsDeps
): Promise<void> {
  if (deps.dbScope.schema !== 'public') return;
  if (await isPgStatStatementsInstalled(deps.sqlClient)) return;
  if (!(await isPgStatStatementsPreloaded(deps.sqlClient))) {
    deps.logger.info(
      'pg_stat_statements is not loaded via shared_preload_libraries; skipping'
    );
    return;
  }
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

export async function resetPgStatStatements(
  deps: EnsurePgStatStatementsDeps
): Promise<boolean> {
  if (deps.dbScope.schema !== 'public') return false;
  if (!(await isPgStatStatementsInstalled(deps.sqlClient))) {
    deps.logger.info('pg_stat_statements is absent; skipping stats reset');
    return false;
  }
  if (!(await isPgStatStatementsPreloaded(deps.sqlClient))) {
    deps.logger.info(
      'pg_stat_statements is not loaded via shared_preload_libraries; skipping stats reset'
    );
    return false;
  }
  await deps.sqlClient.run(sql`SELECT pg_stat_statements_reset()`);
  deps.logger.info(
    'reset pg_stat_statements for the hourly performance window'
  );
  return true;
}
