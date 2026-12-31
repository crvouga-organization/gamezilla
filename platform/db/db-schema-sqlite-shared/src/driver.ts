import {
  asSchemaIdent,
  fingerprintForIndexDef,
} from '@platform/db-schema-shared/index-fingerprint';
import type { SealedPlan } from '@platform/db-schema-shared/operations';
import { planClient } from '@platform/db-schema-shared/plan-client';
import { assertSealedPlan } from '@platform/db-schema-shared/sealed-plan';
import type {
  IndexDef,
  IntrospectedCatalog,
  IntrospectedTable,
  Schema,
} from '@platform/db-schema-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { runSqlStatements } from '@platform/sql-client-shared/statements';
import sql, { ident, join } from '@platform/sql-shared/sql';
import {
  readSqliteCatalog,
  readSqliteTableNames,
  sliceSqliteCatalog,
} from './catalog';
import { assertClientSqlAllowed, emitClientOperation } from './emit';

export type SqliteDriver = {
  reconcile(): Promise<void>;
};

const EMPTY_CATALOG: IntrospectedCatalog = {
  tables: new Map(),
  indexes: [],
  allTableNames: new Set(),
};

async function executeSqlitePlan(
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
    const statement = emitClientOperation(op);
    assertClientSqlAllowed(statement.sql);
    return statement;
  });
  await runSqlStatements(tx, statements);
}

function assertReachedDeclaredSchema(
  schema: Schema,
  catalog: IntrospectedCatalog
): void {
  const residual = planFromCatalog(schema, catalog).operations[0];
  if (residual === undefined) return;
  const target = 'table' in residual ? residual.table : residual.name;
  throw new Error(
    `db-schema sqlite reconcile refused to commit: the database still needs ${residual.kind} on ${target} after the plan ran`
  );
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

function planFromCatalog(
  schema: Schema,
  catalog: IntrospectedCatalog
): SealedPlan {
  const plan = planClient(schema._declared, catalog);
  if (!plan.ok) {
    const detail = plan.drift.map((d) => `${d.path}: ${d.message}`).join('\n');
    throw new Error(`db-schema sqlite reconcile drift:\n${detail}`);
  }
  return plan.plan;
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
    plans.push(planFromCatalog(schema, EMPTY_CATALOG));
  }
  return client.transaction(async (tx) => {
    const catalog = await readSqliteCatalog(tx);
    if (catalog.allTableNames.size > 0) return false;
    for (const plan of plans) {
      await executeSqlitePlan(tx, plan);
    }
    const installed = await readSqliteCatalog(tx);
    for (const schema of schemas) {
      assertReachedDeclaredSchema(
        schema,
        sliceSqliteCatalog(
          installed,
          new Set(Object.keys(schema._declared.tables))
        )
      );
    }
    return true;
  });
}

export function sqlite(schema: Schema, client: SqlClient): SqliteDriver {
  return {
    async reconcile(): Promise<void> {
      const declared = schema._declared;
      await client.transaction(async (tx) => {
        const owned = new Set(Object.keys(declared.tables));
        const plan = planFromCatalog(
          schema,
          await readSqliteCatalog(tx, owned)
        );
        if (plan.operations.length === 0) return;
        await executeSqlitePlan(tx, plan);
        assertReachedDeclaredSchema(schema, await readSqliteCatalog(tx, owned));
      });
    },
  };
}

async function restoreUniqueIndex(
  tx: SqlClient,
  def: IndexDef,
  existing: IntrospectedTable
): Promise<void> {
  const [table, ...columns] = def;
  const identicalPayload = join(
    existing.columns
      .filter(({ name }) => name !== 'id' || columns.includes(name))
      .map(({ name }) => sql`${ident(name)} COLLATE BINARY`),
    ', '
  );
  const keyed = join(
    columns.map((column) => sql`${ident(column)} IS NOT NULL`),
    ' AND '
  );
  await tx.run(sql`DELETE FROM ${ident(table)} WHERE ${keyed} AND rowid NOT IN (
    SELECT MAX(rowid) FROM ${ident(table)} WHERE ${keyed} GROUP BY ${identicalPayload}
  )`);
  await tx.run(
    emitClientOperation({
      kind: 'create_unique_index',
      name: fingerprintForIndexDef(def, true),
      table: asSchemaIdent(table),
      columns: columns.map((column) => asSchemaIdent(column)),
    })
  );
}

export async function restoreSqliteUniqueIndexes(
  client: SqlClient,
  schemas: readonly Schema[]
): Promise<void> {
  await client.transaction(async (tx) => {
    const catalog = await readSqliteCatalog(tx);
    const indexed = new Set<string>(catalog.indexes.map((index) => index.name));
    let restored = false;
    for (const def of schemas.flatMap(
      (schema) => schema._declared.uniqueIndexes
    )) {
      const existing = catalog.tables.get(def[0]);
      if (!existing || indexed.has(fingerprintForIndexDef(def, true))) continue;
      await restoreUniqueIndex(tx, def, existing);
      restored = true;
    }
    const current = restored ? await readSqliteCatalog(tx) : catalog;
    for (const schema of schemas) planFromCatalog(schema, current);
  });
}
