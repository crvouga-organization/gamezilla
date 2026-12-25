import type { BackfillExpression } from '@pkgs/db-schema-root-shared-ts/backfill-expression';
import type { ServerOperation } from '@pkgs/db-schema-root-shared-ts/operations';
import type { DriftError } from '@pkgs/db-schema-root-shared-ts/types';

export const MAX_LOCKED_REWRITE_ROWS = 10_000;
export const BACKFILL_BATCH_ROWS = 1_000;
const MAX_BACKFILL_BATCHES = Math.ceil(
  MAX_LOCKED_REWRITE_ROWS / BACKFILL_BATCH_ROWS
);

export async function forEachBackfillRange(args: {
  readonly column: string;
  readonly fetch: (cursor: string | null) => Promise<readonly { id: string }[]>;
  readonly update: (first: string, last: string) => Promise<void>;
}): Promise<void> {
  let cursor: string | null = null;
  let remaining = MAX_LOCKED_REWRITE_ROWS;
  const cursors = new Set<string>();
  for (let i = 0; i <= MAX_BACKFILL_BATCHES; i++) {
    const batch = await args.fetch(cursor);
    const first = batch[0];
    const last = batch.at(-1);
    if (first === undefined || last === undefined) return;
    if (
      i === MAX_BACKFILL_BATCHES ||
      batch.length > Math.min(remaining, BACKFILL_BATCH_ROWS)
    )
      throw new Error(
        `db-schema backfill of ${args.column} exceeded the locked row budget`
      );
    if (cursors.has(first.id) || cursors.has(last.id))
      throw new Error(`db-schema backfill of ${args.column} failed to advance`);
    await args.update(first.id, last.id);
    remaining -= batch.length;
    cursor = last.id;
    cursors.add(cursor);
  }
}

export type ConstantBackfill = Extract<
  BackfillExpression,
  { readonly kind: 'integer' | 'text' | 'boolean' | 'null' }
>;

export function constantBackfill(
  expression: BackfillExpression
): ConstantBackfill | null {
  switch (expression.kind) {
    case 'integer':
    case 'text':
    case 'boolean':
    case 'null':
      return expression;
    default:
      return null;
  }
}

export function rewritesRowsUnderLock(op: ServerOperation): boolean {
  if (op.kind === 'widen_integer') return true;
  return op.kind === 'backfill' && constantBackfill(op.expression) === null;
}

export function tablesNeedingRowBound(
  operations: readonly ServerOperation[]
): readonly string[] {
  const tables = new Set<string>();
  for (const op of operations) {
    if (rewritesRowsUnderLock(op) && 'table' in op) tables.add(op.table);
  }
  return [...tables].sort();
}

export function lockBudgetDrift(
  operations: readonly ServerOperation[],
  rowsUpTo: ReadonlyMap<string, number>,
  maxRows: number = MAX_LOCKED_REWRITE_ROWS
): DriftError[] {
  const drift: DriftError[] = [];
  for (const op of operations) {
    if (!rewritesRowsUnderLock(op) || !('table' in op)) continue;
    const rows = rowsUpTo.get(op.table);
    if (rows !== undefined && rows <= maxRows) continue;
    const column = 'column' in op ? op.column : '';
    drift.push({
      path: `${op.table}.${column}`,
      message:
        op.kind === 'widen_integer'
          ? `widening to bigint rewrites every row under an exclusive lock and ${op.table} has more than ${String(maxRows)} rows; add a new bigint column instead`
          : `a backfill computed from other columns rewrites every row under an exclusive lock and ${op.table} has more than ${String(maxRows)} rows; use a constant backfill or none`,
    });
  }
  return drift;
}
