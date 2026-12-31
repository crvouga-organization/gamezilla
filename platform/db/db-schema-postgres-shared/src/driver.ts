import { printBackfillExpression } from '@platform/db-schema-shared/backfill-expression';
import type {
  SealedPlan,
  ServerOperation,
} from '@platform/db-schema-shared/operations';
import { planServer } from '@platform/db-schema-shared/plan-server';
import { assertSealedPlan } from '@platform/db-schema-shared/sealed-plan';
import type {
  IntrospectedCatalog,
  ReadonlyDeclaredSchema,
  Schema,
} from '@platform/db-schema-shared/types';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import sql, { ident, raw } from '@platform/sql-shared/sql';
import {
  mapSqlPerTable,
  retrySqlBounded,
} from '@platform/sql-shared/sql-batches';
import {
  createSchemaSql,
  isAbandonedPostgresIndex,
  readDeclaredPostgresIndexes,
  readPostgresCatalog,
  reconcileIsolationSql,
  reconcileLockSql,
  sliceCatalogForSchema,
} from './catalog';
import {
  emitAddColumnWithConstant,
  emitServerOperation,
  FORBIDDEN_SERVER_DDL,
} from './emit';
import { BACKFILL_BATCH_ROWS, forEachBackfillRange } from './lock-budget';
import {
  assertLockBudget,
  isLockTimeoutError,
  lockTimeoutSql,
  TABLE_PHASE_LOCK_ATTEMPTS,
  TABLE_PHASE_LOCK_TIMEOUT_MS,
  tableSteps,
} from './locked-table-phase';

import {expansionComment} from './schema-release';

export type PostgresDriverOptions = {
  readonly skipAdvisoryLock?: boolean;
  readonly alreadyInTransaction?: boolean;
  readonly indexPhase?: 'inline' | 'skip' | 'only';
  readonly preloadedCatalog?: IntrospectedCatalog;
};

export type PostgresDriver = {
  reconcile(): Promise<void>;
};

const INDEX_PHASE_ROUNDS = 3;

type IndexOp = Extract<
  ServerOperation,
  { kind: 'create_index' | 'drop_invalid_index' }
>;

function isIndexOperation(op: ServerOperation): op is IndexOp {
  return op.kind === 'create_index' || op.kind === 'drop_invalid_index';
}

export function assertServerSqlAllowed(statementSql: string): void {
  if (FORBIDDEN_SERVER_DDL.test(statementSql)) {
    throw new Error(
      `db-schema postgres refused destructive SQL: ${statementSql}`
    );
  }
}

async function runServerSql(
  client: SqlClient,
  statement: Sql<unknown>
): Promise<void> {
  assertServerSqlAllowed(statement.sql);
  await client.run(statement);
}

function planFor(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog,
  which: 'table' | 'index'
): SealedPlan {
  const plan = planServer(declared, catalog, { operations: which });
  if (!plan.ok) {
    const detail = plan.drift.map((d) => `${d.path}: ${d.message}`).join('\n');
    throw new Error(`db-schema postgres reconcile drift:\n${detail}`);
  }
  return plan.plan;
}

function assertReachedDeclaredTables(
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog
): void {
  const residual = planFor(declared, catalog, 'table').operations[0];
  if (residual === undefined) return;
  const target = 'table' in residual ? residual.table : residual.name;
  throw new Error(
    `db-schema postgres reconcile refused to commit: the database still needs ${residual.kind} on ${target} after the plan ran`
  );
}

async function fetchBackfillBatch(
  client: SqlClient,
  op: Extract<ServerOperation, { kind: 'backfill' }>,
  cursor: string | null
): Promise<readonly { id: string }[]> {
  if (cursor === null) {
    return client.query<{ id: string }>(
      sql`SELECT id FROM ${ident(op.table)} WHERE ${ident(op.column)} IS NULL ORDER BY id LIMIT ${BACKFILL_BATCH_ROWS}`
    );
  }
  return client.query<{ id: string }>(
    sql`SELECT id FROM ${ident(op.table)} WHERE ${ident(op.column)} IS NULL AND id > ${cursor} ORDER BY id LIMIT ${BACKFILL_BATCH_ROWS}`
  );
}

async function runBatchedBackfill(
  client: SqlClient,
  op: Extract<ServerOperation, { kind: 'backfill' }>
): Promise<void> {
  const expression = raw(printBackfillExpression(op.expression, 'postgres'));
  await forEachBackfillRange({
    column: `${op.table}.${op.column}`,
    fetch: (cursor) => fetchBackfillBatch(client, op, cursor),
    update: (first, last) =>
      runServerSql(
        client,
        sql`UPDATE ${ident(op.table)} SET ${ident(op.column)} = ${expression} WHERE id >= ${first} AND id <= ${last} AND ${ident(op.column)} IS NULL`
      ),
  });
}

async function runIndexOp(
  client: SqlClient,
  op: IndexOp,
  concurrently: boolean
): Promise<void> {
  await runServerSql(client, emitServerOperation(op, { concurrently }));
}

async function executeTablePlan(
  tx: SqlClient,
  plan: SealedPlan,
  declared:ReadonlyDeclaredSchema
): Promise<void> {
  assertSealedPlan(plan, 'postgres');
  await assertLockBudget(tx, plan.operations);
  await mapSqlPerTable(tableSteps(plan.operations), async (step) => {
    if (step.kind === 'add_with_constant') {
      await mapSqlPerTable(
        emitAddColumnWithConstant(step.op, step.value),
        (statement) => runServerSql(tx, statement)
      );
      return;
    }
    const op = step.op;
    if (isIndexOperation(op)) {
      throw new Error(`db-schema refused plan: ${op.kind} outside index phase`);
    }
    if (op.kind === 'backfill') {
      await runBatchedBackfill(tx, op);
      return;
    }
    await runServerSql(tx, emitServerOperation(op, { concurrently: false }));
  });
  const release=declared.release;
  if(release !== undefined){
    for(const op of plan.operations){
      if(op.kind==='add_column') await runServerSql(tx,expansionComment(op,release,declared.tables[op.table]?.[op.column]?.onlineFrom));
    }
  }
}

async function executeIndexPlan(
  client: PostgresSqlClient,
  plan: SealedPlan,
  concurrently: boolean
): Promise<void> {
  assertSealedPlan(plan, 'postgres');
  for (const op of plan.operations) {
    if (!isIndexOperation(op)) {
      throw new Error(`db-schema refused plan: ${op.kind} in index phase`);
    }
    if (op.kind === 'drop_invalid_index') {
      await dropAbandonedIndex(client, op, concurrently);
      continue;
    }
    await runIndexOp(client, op, concurrently);
  }
}

async function dropAbandonedIndex(
  client: PostgresSqlClient,
  op: Extract<IndexOp, { kind: 'drop_invalid_index' }>,
  needsOwnTransaction: boolean
): Promise<void> {
  const dropIfAbandoned = async (tx: SqlClient): Promise<void> => {
    if (needsOwnTransaction) await runServerSql(tx, reconcileIsolationSql());
    await runServerSql(tx, lockTimeoutSql());
    await runServerSql(tx, reconcileLockSql());
    if (
      await isAbandonedPostgresIndex(
        { query: (q) => tx.query(q), dbScope: client.dbScope },
        op.name
      )
    )
      await runIndexOp(tx, op, false);
  };
  if (!needsOwnTransaction) {
    await dropIfAbandoned(client);
    return;
  }
  try {
    await client.transaction(dropIfAbandoned);
  } catch (err) {
    if (!isLockTimeoutError(err)) throw err;
  }
}

function indexesToCreate(plan: SealedPlan): readonly string[] {
  return plan.operations.flatMap((op) =>
    op.kind === 'create_index'
      ? [`${op.name} on ${op.table} (${op.columns.join(', ')})`]
      : []
  );
}

async function runIndexRounds(
  client: PostgresSqlClient,
  declared: ReadonlyDeclaredSchema,
  catalog: IntrospectedCatalog,
  concurrently: boolean
): Promise<void> {
  let plan = planFor(declared, catalog, 'index');
  await retrySqlBounded(INDEX_PHASE_ROUNDS, async () => {
    if (plan.operations.length === 0) return { done: true, value: true };
    await executeIndexPlan(client, plan, concurrently);
    const indexes = await readDeclaredPostgresIndexes(client, declared);
    plan = planFor(declared, { ...catalog, indexes }, 'index');
    return { done: false };
  });
  const missing = indexesToCreate(plan);
  if (missing.length > 0) {
    throw new Error(
      `db-schema postgres reconcile failed: declared indexes are still missing or broken after ${String(INDEX_PHASE_ROUNDS)} rounds: ${missing.join('; ')}`
    );
  }
}

async function runTablePhaseWithLockRetry(
  client: PostgresSqlClient,
  tablePhase: (tx: SqlClient) => Promise<void>
): Promise<void> {
  let lastError: unknown = null;
  const done = await retrySqlBounded(TABLE_PHASE_LOCK_ATTEMPTS, async () => {
    try {
      await client.transaction(tablePhase);
      return { done: true, value: true };
    } catch (err) {
      if (!isLockTimeoutError(err)) throw err;
      lastError = err;
      return { done: false };
    }
  });
  if (done === undefined) {
    throw new Error(
      `db-schema postgres reconcile gave up after ${String(TABLE_PHASE_LOCK_ATTEMPTS)} lock timeouts of ${String(TABLE_PHASE_LOCK_TIMEOUT_MS)}ms; a long transaction holds a table lock: ${String(lastError)}`
    );
  }
}

export function postgres(
  schema: Schema,
  client: PostgresSqlClient,
  options?: PostgresDriverOptions
): PostgresDriver {
  const skipAdvisoryLock = options?.skipAdvisoryLock ?? false;
  const alreadyInTransaction = options?.alreadyInTransaction ?? false;
  const indexPhase = options?.indexPhase ?? 'inline';
  const declared = schema._declared;
  let reusableCatalog: IntrospectedCatalog | undefined;

  const tablePhase = async (tx: SqlClient): Promise<void> => {
    await runServerSql(tx, lockTimeoutSql());
    if (!skipAdvisoryLock) await runServerSql(tx, reconcileLockSql());
    await runServerSql(tx, createSchemaSql(client.dbScope.schema));
    const catalog =
      options?.preloadedCatalog !== undefined
        ? sliceCatalogForSchema(options.preloadedCatalog, declared)
        : await readPostgresCatalog(
            { query: (q) => tx.query(q), dbScope: client.dbScope },
            declared
          );
    const plan = planFor(declared, catalog, 'table');
    if (plan.operations.length === 0) {
      reusableCatalog = catalog;
      return;
    }
    await executeTablePlan(tx, plan, declared);
    const reached = await readPostgresCatalog(
      { query: (q) => tx.query(q), dbScope: client.dbScope },
      declared
    );
    assertReachedDeclaredTables(declared, reached);
    reusableCatalog = reached;
  };

  const indexesPhase = async (): Promise<void> => {
    const catalog =
      reusableCatalog ??
      (options?.preloadedCatalog !== undefined && indexPhase === 'only'
        ? sliceCatalogForSchema(options.preloadedCatalog, declared)
        : await readPostgresCatalog(client, declared));
    await runIndexRounds(client, declared, catalog, !alreadyInTransaction);
  };

  return {
    async reconcile(): Promise<void> {
      if (indexPhase !== 'only') {
        if (alreadyInTransaction) await tablePhase(client);
        else {
          await runTablePhaseWithLockRetry(client, async (tx) => {
            if (!skipAdvisoryLock) {
              await runServerSql(tx, reconcileIsolationSql());
            }
            await tablePhase(tx);
          });
        }
      }
      if (indexPhase !== 'skip') await indexesPhase();
    },
  };
}
