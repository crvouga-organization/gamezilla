import { printBackfillExpression } from '@pkgs/db-schema-root-shared-ts/backfill-expression';
import type {
  SealedPlan,
  ServerOperation,
} from '@pkgs/db-schema-root-shared-ts/operations';
import { planServer } from '@pkgs/db-schema-root-shared-ts/plan-server';
import { assertSealedPlan } from '@pkgs/db-schema-root-shared-ts/sealed-plan';
import type {
  IntrospectedCatalog,
  ReadonlyDeclaredSchema,
  Schema,
} from '@pkgs/db-schema-root-shared-ts/types';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { ident, raw } from '@pkgs/sql-root-shared-ts/sql';
import {
  mapSqlPerTable,
  retrySqlBounded,
} from '@pkgs/sql-root-shared-ts/sql-batches';
import {
  createSchemaSql,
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

export type PostgresDriverOptions = {
  readonly skipAdvisoryLock?: boolean;
  readonly alreadyInTransaction?: boolean;
  readonly indexPhase?: 'inline' | 'skip' | 'only';
  readonly preloadedCatalog?: IntrospectedCatalog;
};

export type PostgresDriver = {
  reconcile(): Promise<void>;
};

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

function fetchBackfillBatch(
  client: SqlClient,
  op: Extract<ServerOperation, { kind: 'backfill' }>,
  cursor: string | null
): Promise<readonly { id: string }[]> {
  return new Promise<readonly { id: string }[]>((resolve) => {
    if (cursor === null) {
      resolve(
        client.query<{ id: string }>(
          sql`SELECT id FROM ${ident(op.table)} WHERE ${ident(op.column)} IS NULL ORDER BY id LIMIT ${BACKFILL_BATCH_ROWS}`
        )
      );
      return;
    }
    resolve(
      client.query<{ id: string }>(
        sql`SELECT id FROM ${ident(op.table)} WHERE ${ident(op.column)} IS NULL AND id > ${cursor} ORDER BY id LIMIT ${BACKFILL_BATCH_ROWS}`
      )
    );
  });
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
  plan: SealedPlan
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
}

async function executeIndexPlan(
  client: SqlClient,
  plan: SealedPlan,
  concurrently: boolean
): Promise<void> {
  assertSealedPlan(plan, 'postgres');
  for (const op of plan.operations) {
    if (!isIndexOperation(op)) {
      throw new Error(`db-schema refused plan: ${op.kind} in index phase`);
    }
    await runIndexOp(client, op, concurrently);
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
    await executeTablePlan(tx, plan);
    reusableCatalog = plan.operations.length === 0 ? catalog : undefined;
  };

  const indexesPhase = async (): Promise<void> => {
    const catalog =
      reusableCatalog ??
      (options?.preloadedCatalog !== undefined && indexPhase === 'only'
        ? sliceCatalogForSchema(options.preloadedCatalog, declared)
        : await readPostgresCatalog(client, declared));
    const plan = planFor(declared, catalog, 'index');
    await executeIndexPlan(client, plan, !alreadyInTransaction);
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
