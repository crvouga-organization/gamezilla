import { lintMigration } from '@platform/db-migrations-shared/lint';
import {
  computeStatus,
  type MigrationStatus,
  pendingMigrations,
} from '@platform/db-migrations-shared/status';
import type {
  AppliedMigration,
  LintDiagnostic,
  Migration,
  MigrationEngine,
} from '@platform/db-migrations-shared/types';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  createPostgresDbScope,
  type PostgresDbScope,
} from '@platform/sql-client-shared/postgres-db-scope';
import { runSqlStatements } from '@platform/sql-client-shared/statements';
import sql, { ident, unsafe } from '@platform/sql-shared/sql';
import { MIGRATIONS_TABLE, migrationsSchema } from './migrations-schema';
import { loadMigrationDirectory } from './read-dir';

export type ApplyOptions = {
  readonly engine: MigrationEngine;
  readonly now: () => number;
  readonly lintGate?: boolean;
  readonly dryRun?: boolean;
};

export type ApplyResult = {
  readonly applied: readonly string[];
  readonly pending: readonly Migration[];
  readonly diagnostics: readonly LintDiagnostic[];
  readonly dryRun: boolean;
};

function postgresDbScopeOf(client: SqlClient): PostgresDbScope {
  const scope: unknown = 'dbScope' in client ? client.dbScope : undefined;
  if (
    typeof scope !== 'object' ||
    scope === null ||
    !('schema' in scope) ||
    typeof scope.schema !== 'string'
  ) {
    throw new Error('db-migrations: postgres client has no database scope');
  }
  return createPostgresDbScope(scope.schema);
}

async function ensureMigrationsTable(
  client: SqlClient,
  engine: MigrationEngine
): Promise<void> {
  if (engine === 'postgres') {
    await reconcilePostgresSchema(
      client,
      migrationsSchema,
      postgresDbScopeOf(client)
    );
    return;
  }
  await reconcileSqliteSchema(client, migrationsSchema);
}

export async function readAppliedMigrations(
  client: SqlClient
): Promise<readonly AppliedMigration[]> {
  try {
    const rows = await client.query<{
      id: string;
      name: string;
      hash: string;
      applied_at: number;
    }>(sql`
      SELECT id, name, hash, applied_at FROM ${ident(MIGRATIONS_TABLE)} ORDER BY id ASC
    `);
    return rows.map((row) => ({
      version: row.id,
      name: row.name,
      hash: row.hash,
      appliedAt: row.applied_at,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/no such table|does not exist|undefined table/i.test(message))
      return [];
    throw error;
  }
}

async function recordApplied(
  client: SqlClient,
  migration: Migration,
  appliedAt: number
): Promise<void> {
  const iso = new Date(appliedAt).toISOString();
  await client.run(sql`
    INSERT INTO ${ident(MIGRATIONS_TABLE)} (id, name, hash, applied_at, created_at, updated_at, deleted_at)
    VALUES (${migration.version}, ${migration.name}, ${migration.hash}, ${appliedAt}, ${iso}, ${iso}, ${null})
  `);
}

async function applyOne(
  client: SqlClient,
  migration: Migration,
  appliedAt: number
): Promise<void> {
  const statements = migration.statements.map((statement) =>
    unsafe<unknown>(statement)
  );
  if (migration.directive.transactional) {
    await client.transaction(async (tx) => {
      await runSqlStatements(tx, statements);
      await recordApplied(tx, migration, appliedAt);
    });
    return;
  }
  await runSqlStatements(client, statements);
  await recordApplied(client, migration, appliedAt);
}

export async function applyMigrations(
  client: SqlClient,
  directory: string,
  options: ApplyOptions
): Promise<ApplyResult> {
  const { migrations } = loadMigrationDirectory(directory);
  await ensureMigrationsTable(client, options.engine);
  const pending = pendingMigrations(
    migrations,
    await readAppliedMigrations(client)
  );
  const diagnostics = pending.flatMap((migration) =>
    lintMigration(migration, { engine: options.engine })
  );
  if (options.lintGate !== false) {
    const errors = diagnostics.filter((d) => d.severity === 'error');
    if (errors.length > 0) {
      throw new Error(
        `db-migrations: lint gate refused ${errors.length} error(s):\n${errors.map((d) => `  ${d.migration ?? ''} ${d.code}: ${d.message}`).join('\n')}`
      );
    }
  }
  if (options.dryRun === true)
    return { applied: [], pending, diagnostics, dryRun: true };
  const done: string[] = [];
  for (const migration of pending) {
    await applyOne(client, migration, options.now());
    done.push(migration.version);
  }
  return { applied: done, pending, diagnostics, dryRun: false };
}

export async function migrationStatus(
  client: SqlClient,
  directory: string
): Promise<MigrationStatus> {
  const { migrations } = loadMigrationDirectory(directory);
  return computeStatus(migrations, await readAppliedMigrations(client));
}

export async function baselineMigrations(
  client: SqlClient,
  directory: string,
  upToVersion: string,
  options: { readonly engine: MigrationEngine; readonly now: () => number }
): Promise<readonly string[]> {
  const { migrations } = loadMigrationDirectory(directory);
  if (!migrations.some((m) => m.version === upToVersion)) {
    throw new Error(
      `db-migrations: baseline target ${upToVersion} is not a migration file in ${directory}`
    );
  }
  await ensureMigrationsTable(client, options.engine);
  if ((await readAppliedMigrations(client)).length > 0) {
    throw new Error(
      'db-migrations: baseline refuses a database with recorded migrations — baseline only an untouched database'
    );
  }
  const done: string[] = [];
  await client.transaction(async (tx) => {
    for (const migration of migrations) {
      if (migration.version > upToVersion) break;
      await recordApplied(tx, migration, options.now());
      done.push(migration.version);
    }
  });
  return done;
}
