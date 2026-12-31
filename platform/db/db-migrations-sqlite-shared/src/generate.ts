import { lintMigration } from '@platform/db-migrations-shared/lint';
import { createMigration } from '@platform/db-migrations-shared/migration';
import type { Migration } from '@platform/db-migrations-shared/types';
import type {
  ClientOperation,
  SealedPlan,
} from '@platform/db-schema-shared/operations';
import { planClient } from '@platform/db-schema-shared/plan-client';
import type {
  IntrospectedCatalog,
  ReadonlyDeclaredSchema,
} from '@platform/db-schema-shared/types';
import { emitClientOperation } from '@platform/db-schema-sqlite-shared/emit';

export type GenerateSqliteMigrationArgs = {
  readonly version: string;
  readonly name: string;
  readonly description?: string;
};

function isClientOperation(
  op: SealedPlan['operations'][number]
): op is ClientOperation {
  return (
    op.kind === 'create_table' ||
    op.kind === 'create_unique_index' ||
    op.kind === 'add_column' ||
    op.kind === 'backfill' ||
    op.kind === 'create_index'
  );
}

export function renderSqlitePlanMigration(
  plan: SealedPlan,
  args: GenerateSqliteMigrationArgs
): Migration {
  const statements = plan.operations.map((op) => {
    if (!isClientOperation(op)) {
      throw new Error(`db-migrations: sqlite does not permit ${op.kind}`);
    }
    return emitClientOperation(op).sql;
  });
  const migration = createMigration({
    version: args.version,
    name: args.name,
    engine: 'sqlite',
    statements,
    ...(args.description !== undefined
      ? { directive: { description: args.description } }
      : {}),
  });
  const errors = lintMigration(migration, { engine: 'sqlite' }).filter(
    (d) => d.severity === 'error'
  );
  if (errors.length > 0) {
    throw new Error(
      `db-migrations: generated sqlite migration failed lint:\n${errors.map((d) => `  ${d.code}: ${d.message}`).join('\n')}`
    );
  }
  return migration;
}

export function planAndRenderSqliteMigration(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog,
  args: GenerateSqliteMigrationArgs
): Migration {
  const planned = planClient(declared, catalog);
  if (!planned.ok) {
    throw new Error(
      `db-migrations: cannot generate sqlite migration — drift:\n${planned.drift.map((d) => `  ${d.path}: ${d.message}`).join('\n')}`
    );
  }
  return renderSqlitePlanMigration(planned.plan, args);
}
