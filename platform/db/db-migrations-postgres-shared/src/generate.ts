import { lintMigration } from '@platform/db-migrations-shared/lint';
import { createMigration } from '@platform/db-migrations-shared/migration';
import type { Migration } from '@platform/db-migrations-shared/types';
import { emitServerOperation } from '@platform/db-schema-postgres-shared/emit';
import type { SealedPlan } from '@platform/db-schema-shared/operations';
import { planServer } from '@platform/db-schema-shared/plan-server';
import type {
  IntrospectedCatalog,
  ReadonlyDeclaredSchema,
} from '@platform/db-schema-shared/types';

export type GeneratePostgresMigrationArgs = {
  readonly version: string;
  readonly name: string;
  readonly description?: string;
};

export function renderPostgresPlanMigration(
  plan: SealedPlan,
  args: GeneratePostgresMigrationArgs
): Migration {
  const hasIndexOperation = plan.operations.some(
    (op) => op.kind === 'create_index' || op.kind === 'drop_invalid_index'
  );
  const migration = createMigration({
    version: args.version,
    name: args.name,
    engine: 'postgres',
    statements: plan.operations.map(
      (op) => emitServerOperation(op, { concurrently: true }).sql
    ),
    directive: {
      ...(hasIndexOperation ? { transactional: false } : {}),
      ...(args.description !== undefined
        ? { description: args.description }
        : {}),
    },
  });
  const errors = lintMigration(migration, { engine: 'postgres' }).filter(
    (d) => d.severity === 'error'
  );
  if (errors.length > 0) {
    throw new Error(
      `db-migrations: generated postgres migration failed lint:\n${errors.map((d) => `  ${d.code}: ${d.message}`).join('\n')}`
    );
  }
  return migration;
}

export function planAndRenderPostgresMigration(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog,
  args: GeneratePostgresMigrationArgs
): Migration {
  const planned = planServer(declared, catalog);
  if (!planned.ok) {
    throw new Error(
      `db-migrations: cannot generate postgres migration — drift:\n${planned.drift.map((d) => `  ${d.path}: ${d.message}`).join('\n')}`
    );
  }
  return renderPostgresPlanMigration(planned.plan, args);
}
