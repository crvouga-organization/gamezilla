import {
  asSchemaIdent,
  fingerprintForIndexDef,
} from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import type { SealedPlan } from '@pkgs/db-schema-root-shared-ts/operations';
import { planClient } from '@pkgs/db-schema-root-shared-ts/plan-client';
import { assertSealedPlan } from '@pkgs/db-schema-root-shared-ts/sealed-plan';
import type {
  IndexDef,
  IntrospectedCatalog,
  Schema,
} from '@pkgs/db-schema-root-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { runSqlStatements } from '@pkgs/sql-client-root-shared-ts/statements';
import sql, { ident, join } from '@pkgs/sql-root-shared-ts/sql';
import { readSqliteCatalog, readSqliteTableNames } from './catalog';
import { emitClientOperation } from './emit';

export type SqliteDriver = {
  reconcile(): Promise<void>;
};

const EMPTY_CATALOG: IntrospectedCatalog = {
  tables: new Map(),
  indexes: [],
  allTableNames: new Set(),
};

function planSealedForEmpty(schema: Schema): SealedPlan {
  const plan = planClient(schema._declared, EMPTY_CATALOG);
  if (!plan.ok) {
    const detail = plan.drift.map((d) => `${d.path}: ${d.message}`).join('\n');
    throw new Error(`db-schema sqlite reconcile drift:\n${detail}`);
  }
  return plan.plan;
}

export async function executeSqlitePlan(
  tx: SqlClient,
  plan: SealedPlan
): Promise<void> {
  assertSealedPlan(plan, 'sqlite');
  const statements = plan.operations.map((op) => {
    if (!isClientOperation(op)) {
      throw new Error(
        `db-schema refused plan: sqlite does not permit ${op.kind}`
      );
    }
    return emitClientOperation(op);
  });
  await runSqlStatements(tx, statements);
}

function isClientOperation(
  op: SealedPlan['operations'][number]
): op is Parameters<typeof emitClientOperation>[0] {
  return (
    op.kind === 'create_table' ||
    op.kind === 'create_unique_index' ||
    op.kind === 'add_column' ||
    op.kind === 'backfill' ||
    op.kind === 'create_index'
  );
}

function reconcileFromCatalog(
  tx: SqlClient,
  schema: Schema,
  catalog: IntrospectedCatalog
): Promise<void> {
  const plan = planClient(schema._declared, catalog);
  if (!plan.ok) {
    const detail = plan.drift.map((d) => `${d.path}: ${d.message}`).join('\n');
    throw new Error(`db-schema sqlite reconcile drift:\n${detail}`);
  }
  return executeSqlitePlan(tx, plan.plan);
}

export async function installEmptySqliteSchemas(
  client: SqlClient,
  schemas: readonly Schema[]
): Promise<boolean> {
  const names = schemas.flatMap((schema) =>
    Object.keys(schema._declared.tables)
  );
  if (new Set(names).size !== names.length) return false;
  const existing = await readSqliteTableNames(client);
  if (existing.size > 0) return false;
  const plans: SealedPlan[] = [];
  for (const schema of schemas) {
    plans.push(planSealedForEmpty(schema));
  }
  return client.transaction(async (tx) => {
    const catalog = await readSqliteCatalog(tx);
    if (catalog.allTableNames.size > 0) return false;
    for (const plan of plans) {
      await executeSqlitePlan(tx, plan);
    }
    return true;
  });
}

export function sqlite(schema: Schema, client: SqlClient): SqliteDriver {
  return {
    async reconcile(): Promise<void> {
      const declared = schema._declared;
      await client.transaction(async (tx) => {
        const catalog = await readSqliteCatalog(
          tx,
          new Set(Object.keys(declared.tables))
        );
        await reconcileFromCatalog(tx, schema, catalog);
      });
    },
  };
}

function restoreUniqueIndex(client: SqlClient, def: IndexDef): Promise<void> {
  const [table, ...columns] = def;
  const keys = join(
    columns.map((column) => ident(column)),
    ', '
  );
  const keyed = join(
    columns.map((column) => sql`${ident(column)} IS NOT NULL`),
    ' AND '
  );
  return client.transaction(async (tx) => {
    await tx.run(sql`DELETE FROM ${ident(table)} WHERE ${keyed} AND rowid NOT IN (
      SELECT MAX(rowid) FROM ${ident(table)} WHERE ${keyed} GROUP BY ${keys}
    )`);
    await tx.run(
      emitClientOperation({
        kind: 'create_unique_index',
        name: fingerprintForIndexDef(def, true),
        table: asSchemaIdent(table),
        columns: columns.map((column) => asSchemaIdent(column)),
      })
    );
  });
}

export async function restoreSqliteUniqueIndexes(
  client: SqlClient,
  schemas: readonly Schema[]
): Promise<void> {
  const catalog = await readSqliteCatalog(client);
  const indexed = new Set<string>(catalog.indexes.map((index) => index.name));
  const missing = schemas
    .flatMap((schema) => schema._declared.uniqueIndexes)
    .filter(
      (def) =>
        catalog.tables.has(def[0]) &&
        !indexed.has(fingerprintForIndexDef(def, true))
    );
  for (const def of missing) await restoreUniqueIndex(client, def);
}
