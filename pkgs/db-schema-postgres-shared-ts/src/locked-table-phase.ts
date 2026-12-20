import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  type ConstantBackfill,
  constantBackfill,
  lockBudgetDrift,
  MAX_LOCKED_REWRITE_ROWS,
  tablesNeedingRowBound,
} from '@pkgs/db-schema-postgres-shared-ts/lock-budget';
import type { ServerOperation } from '@pkgs/db-schema-root-shared-ts/operations';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { ident, raw } from '@pkgs/sql-root-shared-ts/sql';
import { mapSqlPerTable } from '@pkgs/sql-root-shared-ts/sql-batches';

export const TABLE_PHASE_LOCK_TIMEOUT_MS = 3000;
export const TABLE_PHASE_LOCK_ATTEMPTS = 5;

export function lockTimeoutSql(): Sql<void> {
  return raw(
    `SET LOCAL lock_timeout = '${String(TABLE_PHASE_LOCK_TIMEOUT_MS)}ms'`
  );
}

export function isLockTimeoutError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null) {
    for (const key of ['sqlState', 'sqlstate', 'code', 'errno']) {
      const state: unknown = Reflect.get(err, key);
      if (typeof state === 'string' && /^[A-Z0-9]{5}$/.test(state))
        return state === '55P03';
    }
  }
  const message = err instanceof Error ? err.message : String(err);
  return /lock timeout|could not obtain lock/i.test(message);
}

async function rowsUpTo(
  tx: SqlClient,
  table: string,
  cap: number
): Promise<number> {
  await tx.run(sql`LOCK TABLE ${ident(table)} IN SHARE ROW EXCLUSIVE MODE`);
  const rows = await tx.query<{ n: number | string }>(
    sql`SELECT count(*)::int AS n FROM (SELECT 1 FROM ${ident(table)} LIMIT ${cap}) capped`
  );
  const count = rows[0]?.n;
  if (
    rows.length !== 1 ||
    !(
      typeof count === 'number' ||
      (typeof count === 'string' && /^(0|[1-9][0-9]*)$/.test(count))
    ) ||
    !Number.isSafeInteger(Number(count)) ||
    Number(count) < 0
  ) {
    throw new Error(
      `db-schema refused rewrite: invalid row count for ${table}`
    );
  }
  return Number(count);
}

export async function assertLockBudget(
  tx: SqlClient,
  operations: readonly ServerOperation[]
): Promise<void> {
  const tables = tablesNeedingRowBound(operations);
  const sizes = await mapSqlPerTable(tables, (table) =>
    rowsUpTo(tx, table, MAX_LOCKED_REWRITE_ROWS + 1)
  );
  const counts = new Map(
    tables.map((table, i) => [table, present(sizes[i], 'row count')])
  );
  const drift = lockBudgetDrift(operations, counts);
  if (drift.length === 0) return;
  const detail = drift.map((d) => `${d.path}: ${d.message}`).join('\n');
  throw new Error(`db-schema postgres reconcile refused:\n${detail}`);
}

export type TableStep =
  | { readonly kind: 'op'; readonly op: ServerOperation }
  | {
      readonly kind: 'add_with_constant';
      readonly op: Extract<ServerOperation, { kind: 'add_column' }>;
      readonly value: ConstantBackfill;
    };

function constantFor(
  operations: readonly ServerOperation[],
  table: string,
  column: string
): ConstantBackfill | null {
  for (const op of operations) {
    if (op.kind !== 'backfill' || op.table !== table || op.column !== column)
      continue;
    return constantBackfill(op.expression);
  }
  return null;
}

export function tableSteps(
  operations: readonly ServerOperation[]
): readonly TableStep[] {
  const steps: TableStep[] = [];
  for (const op of operations) {
    if (op.kind === 'backfill' && constantBackfill(op.expression) !== null)
      continue;
    const value =
      op.kind === 'add_column'
        ? constantFor(operations, op.table, op.column)
        : null;
    if (op.kind === 'add_column' && value !== null && value.kind !== 'null') {
      steps.push({ kind: 'add_with_constant', op, value });
      continue;
    }
    steps.push({ kind: 'op', op });
  }
  return steps;
}
