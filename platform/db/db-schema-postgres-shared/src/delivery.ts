import type {
  CreateTableColumn,
  SealedPlan,
  ServerOperation,
} from '@platform/db-schema-shared/operations';
import { planServer } from '@platform/db-schema-shared/plan-server';
import { assertSealedPlan } from '@platform/db-schema-shared/sealed-plan';
import {
  normalizePgPhysical,
  PG_TYPE_SQL,
} from '@platform/db-schema-shared/type-map';
import {
  type IntrospectedCatalog,
  MANAGED_IMPLICIT_SET,
  type ReadonlyDeclaredSchema,
} from '@platform/db-schema-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';
import { sliceCatalogForSchema } from './catalog';
import { runBatchedBackfill } from './driver';
import { assertLockBudget, tableSteps } from './locked-table-phase';

function column(
  declared: ReadonlyDeclaredSchema,
  table: string,
  col: Pick<CreateTableColumn, 'name' | 'physicalPostgres' | 'type'>
) {
  return {
    name: col.name,
    type: normalizePgPhysical(col.physicalPostgres ?? PG_TYPE_SQL[col.type]),
    release: declared.release,
    source: declared.tables[table]?.[col.name]?.onlineFrom,
  };
}

export function createTableStatement(
  target: string,
  columns: string,
  keys: string
) {
  return sql`SELECT delivery_api.create_table(${target},${columns}::jsonb,${keys}::jsonb)`;
}

export function addColumnStatement(target: string, spec: string) {
  return sql`SELECT delivery_api.add_column(${target},${spec}::jsonb)`;
}

async function createTable(
  tx: SqlClient,
  declared: ReadonlyDeclaredSchema,
  plan: SealedPlan,
  op: Extract<ServerOperation, { kind: 'create_table' }>
) {
  const columns = op.columns
    .filter((c) => !MANAGED_IMPLICIT_SET.has(c.name))
    .map((c) => column(declared, op.table, c));
  columns.sort((a, b) => Number(!!a.source) - Number(!!b.source));
  const keys = plan.operations.filter(
    (k) => k.kind === 'create_unique_index' && k.table === op.table
  );
  await tx.run(
    createTableStatement(
      op.table,
      JSON.stringify(columns),
      JSON.stringify(keys)
    )
  );
}

function assertAdditive(plan: SealedPlan) {
  assertSealedPlan(plan, 'postgres');
  for (const op of plan.operations) {
    if (
      op.kind === 'add_column' ||
      op.kind === 'create_table' ||
      op.kind === 'backfill'
    )
      continue;
    if (
      op.kind === 'create_unique_index' &&
      plan.operations.some(
        (t) => t.kind === 'create_table' && t.table === op.table
      )
    )
      continue;
    throw new Error(
      'Delivery cannot change existing constraints or column definitions: ' +
        op.kind
    );
  }
}

async function apply(
  tx: SqlClient,
  declared: ReadonlyDeclaredSchema,
  plan: SealedPlan
) {
  assertAdditive(plan);
  await assertLockBudget(tx, plan.operations);
  await mapSqlPerTable(tableSteps(plan.operations), async (step) => {
    const op = step.op;
    if (op.kind === 'create_table') await createTable(tx, declared, plan, op);
    if (op.kind === 'backfill') await runBatchedBackfill(tx, op);
    if (op.kind !== 'add_column') return;
    const initial =
      step.kind === 'add_with_constant' && step.value.kind !== 'null'
        ? step.value.value
        : null;
    const spec = {
      ...column(declared, op.table, { ...op, name: op.column }),
      initial,
    };
    await tx.run(addColumnStatement(op.table, JSON.stringify(spec)));
  });
}

export async function expandDeclaredTables(
  tx: SqlClient,
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog
) {
  const result = planServer(
    declared,
    sliceCatalogForSchema(catalog, declared),
    { operations: 'table' }
  );
  if (!result.ok)
    throw new Error(
      result.drift.map((d) => d.path + ': ' + d.message).join('\n')
    );
  if (result.operations.length === 0) return false;
  await apply(tx, declared, result.plan);
  return true;
}

export async function deliverySession(db: SqlClient) {
  const [session] = await db.query(sql<{
    principal: string | null;
    installed: boolean;
  }>`SELECT current_setting('session_authorization',true) AS principal,
    count(*)>0 AS installed FROM pg_namespace WHERE nspname='delivery_api'`);
  if (!session) throw new Error('Unable to identify the database principal');
  return session;
}

export async function requiresAdditiveDelivery(db: SqlClient) {
  const session = await deliverySession(db);
  if (session.principal === 'delivery' && !session.installed)
    throw new Error('Database delivery operations have not been provisioned');
  return session.installed;
}
