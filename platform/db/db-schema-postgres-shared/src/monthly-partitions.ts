// @sql-vendor-ok

import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import {
  emitCreateMonthlyPartition,
  emitCreatePartitionedIndex,
  emitCreatePartitionedTable,
  emitDetachMonthlyPartition,
  emitDropDetachedMonthlyPartition,
  emitPartitionLockTimeout,
  type PartitionedIndexSpec,
  type PartitionedTableSpec,
} from './emit';
import {
  assertValidPartitionParent,
  isMonthlyPartitionExpired,
  type MonthlyPartitionPolicy,
  type MonthlyPartitionStrategy,
  type MonthlyPartitionWindow,
  plannedMonthlyPartitions,
  verifiedPartitionWindow,
} from './monthly-partition-windows';

export {
  addMonths,
  formatMonthPrefix,
  isMonthlyPartitionExpired,
  type MonthlyPartitionPolicy,
  type MonthlyPartitionStrategy,
  type MonthlyPartitionWindow,
  type MonthSlot,
  monthlyPartitionName,
  monthlyPartitionWindow,
  monthSlotFromMs,
  parseMonthlyPartitionName,
  parseRangeBoundExpr,
  plannedMonthlyPartitions,
} from './monthly-partition-windows';

export type AttachedPartition = {
  readonly partitionName: string;
  readonly boundExpr: string;
  readonly window: MonthlyPartitionWindow | null;
};

export type PartitionedTableState =
  | { readonly partitioned: false }
  | {
      readonly partitioned: true;
      readonly partitionKeyDef: string;
      readonly partitions: readonly AttachedPartition[];
    };

export type EnsurePartitionsResult = {
  readonly partitioned: boolean;
  readonly created: readonly string[];
  readonly existing: readonly string[];
};

export type RetirePartitionsResult = {
  readonly partitioned: boolean;
  readonly retired: readonly string[];
  readonly skipped: readonly string[];
};

export type PartitionMaintenanceLogger = {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
};

const DEFAULT_LOCK_TIMEOUT_MS = 3_000;
const DEFAULT_MAX_RETIRE_PARTITIONS = 12;

function isCatalogUnavailableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /no such table:\s*pg_class|does not exist|no such function:\s*pg_get_expr/i.test(
    message
  );
}

function errorSqlState(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  if ('code' in error && typeof error.code === 'string') return error.code;
  if ('cause' in error) return errorSqlState(error.cause);
  return undefined;
}

function isCannotRunInTransactionError(error: unknown): boolean {
  const code = errorSqlState(error);
  if (code === '25001') return true;
  const message = error instanceof Error ? error.message : String(error);
  return /cannot run inside a transaction block|CONCURRENTLY/i.test(message);
}

export function isPartitionMaintenanceRecoverableError(
  error: unknown
): boolean {
  const code = errorSqlState(error);
  if (code === '55P03' || code === '42501') return true;
  const message = error instanceof Error ? error.message : String(error);
  return /lock timeout|permission denied|must be owner/i.test(message);
}

export async function findPartitionedTables(
  db: Pick<SqlClient, 'query'>,
  tables: readonly string[],
  schema?: string
): Promise<ReadonlySet<string>> {
  if (tables.length === 0) return new Set();
  for (const table of tables) assertValidPartitionParent(table);
  try {
    const rows =
      schema === undefined
        ? await db.query<{ relname: string }>(sql`
            SELECT c.relname
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = current_schema()
               AND c.relkind = 'p'
               AND c.relname IN (${join([...tables])})
          `)
        : await db.query<{ relname: string }>(sql`
            SELECT c.relname
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = ${schema}
               AND c.relkind = 'p'
               AND c.relname IN (${join([...tables])})
          `);
    return new Set(rows.map((row) => row.relname));
  } catch (error: unknown) {
    if (isCatalogUnavailableError(error)) return new Set();
    throw error;
  }
}

export async function inspectMonthlyPartitionedTable(
  db: Pick<SqlClient, 'query'>,
  args: {
    readonly table: string;
    readonly strategy: MonthlyPartitionStrategy;
    readonly schema?: string;
  }
): Promise<PartitionedTableState> {
  assertValidPartitionParent(args.table);
  let parentRows: readonly { partkey: string | null }[];
  try {
    parentRows =
      args.schema === undefined
        ? await db.query<{ partkey: string | null }>(sql`
            SELECT pg_get_partkeydef(c.oid) AS partkey
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = current_schema()
               AND c.relname = ${args.table}
               AND c.relkind = 'p'
          `)
        : await db.query<{ partkey: string | null }>(sql`
            SELECT pg_get_partkeydef(c.oid) AS partkey
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = ${args.schema}
               AND c.relname = ${args.table}
               AND c.relkind = 'p'
          `);
  } catch (error: unknown) {
    if (isCatalogUnavailableError(error)) return { partitioned: false };
    throw error;
  }
  const parent = parentRows[0];
  if (parent === undefined) return { partitioned: false };

  const childRows =
    args.schema === undefined
      ? await db.query<{ child: string; bound: string | null }>(sql`
          SELECT child.relname AS child,
                 pg_get_expr(child.relpartbound, child.oid) AS bound
            FROM pg_inherits i
            JOIN pg_class parent ON parent.oid = i.inhparent
            JOIN pg_class child ON child.oid = i.inhrelid
            JOIN pg_namespace n ON n.oid = parent.relnamespace
           WHERE n.nspname = current_schema()
             AND parent.relname = ${args.table}
             AND child.relispartition
           ORDER BY child.relname
        `)
      : await db.query<{ child: string; bound: string | null }>(sql`
          SELECT child.relname AS child,
                 pg_get_expr(child.relpartbound, child.oid) AS bound
            FROM pg_inherits i
            JOIN pg_class parent ON parent.oid = i.inhparent
            JOIN pg_class child ON child.oid = i.inhrelid
            JOIN pg_namespace n ON n.oid = parent.relnamespace
           WHERE n.nspname = ${args.schema}
             AND parent.relname = ${args.table}
             AND child.relispartition
           ORDER BY child.relname
        `);

  const partitions: AttachedPartition[] = childRows.map((row) => {
    const boundExpr = row.bound ?? '';
    return {
      partitionName: row.child,
      boundExpr,
      window: verifiedPartitionWindow(
        args.table,
        row.child,
        boundExpr,
        args.strategy
      ),
    };
  });

  return {
    partitioned: true,
    partitionKeyDef: parent.partkey ?? '',
    partitions,
  };
}

export async function ensureMonthlyPartitions(
  db: SqlClient,
  policy: MonthlyPartitionPolicy,
  options: {
    readonly nowMs: number;
    readonly schema?: string;
    readonly lockTimeoutMs?: number;
  }
): Promise<EnsurePartitionsResult> {
  assertValidPartitionParent(policy.table);
  const state = await inspectMonthlyPartitionedTable(db, {
    table: policy.table,
    strategy: policy.strategy,
    ...(options.schema === undefined ? {} : { schema: options.schema }),
  });
  if (!state.partitioned) {
    return { partitioned: false, created: [], existing: [] };
  }
  const attachedNames = new Set(state.partitions.map((p) => p.partitionName));
  const planned = plannedMonthlyPartitions(policy, options.nowMs);
  const missing = planned.filter(
    (window) => !attachedNames.has(window.partitionName)
  );
  const existing = planned
    .filter((window) => attachedNames.has(window.partitionName))
    .map((window) => window.partitionName);
  if (missing.length === 0) {
    return { partitioned: true, created: [], existing };
  }
  const lockTimeoutMs = options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
  await db.transaction(async (tx) => {
    await tx.run(emitPartitionLockTimeout(lockTimeoutMs));
    for (const window of missing) {
      await tx.run(
        emitCreateMonthlyPartition({
          table: window.table,
          partitionName: window.partitionName,
          lowerBound: window.lowerBound,
          upperBound: window.upperBound,
        })
      );
    }
  });
  return {
    partitioned: true,
    created: missing.map((window) => window.partitionName),
    existing,
  };
}

function resolveRetirementCutoff(
  policy: MonthlyPartitionPolicy,
  options: { readonly cutoffMs?: number; readonly cutoffPrefix?: string }
) {
  if (policy.strategy === 'month_prefix') {
    assert.ok(
      typeof options.cutoffPrefix === 'string',
      'month_prefix partition retirement requires cutoffPrefix'
    );
    return {
      strategy: 'month_prefix' as const,
      cutoffPrefix: options.cutoffPrefix,
    };
  }
  assert.ok(
    typeof options.cutoffMs === 'number',
    'timestamp partition retirement requires cutoffMs'
  );
  return {
    strategy: 'timestamp' as const,
    cutoffMs: options.cutoffMs,
  };
}

export async function retireExpiredMonthlyPartitions(
  db: SqlClient,
  policy: MonthlyPartitionPolicy,
  options: {
    readonly cutoffMs?: number;
    readonly cutoffPrefix?: string;
    readonly schema?: string;
    readonly maxPartitions?: number;
    readonly lockTimeoutMs?: number;
    readonly concurrently?: boolean;
    readonly canRetirePartition?: (
      partitionName: string,
      window: MonthlyPartitionWindow
    ) => Promise<boolean>;
  }
): Promise<RetirePartitionsResult> {
  assertValidPartitionParent(policy.table);
  const maxPartitions = options.maxPartitions ?? DEFAULT_MAX_RETIRE_PARTITIONS;
  assert.positiveInteger(maxPartitions, 'maxPartitions must be positive');
  const cutoff = resolveRetirementCutoff(policy, options);

  const state = await inspectMonthlyPartitionedTable(db, {
    table: policy.table,
    strategy: policy.strategy,
    ...(options.schema === undefined ? {} : { schema: options.schema }),
  });
  if (!state.partitioned) {
    return { partitioned: false, retired: [], skipped: [] };
  }

  const expired = state.partitions
    .flatMap((part) => (part.window === null ? [] : [part.window]))
    .filter((window) => isMonthlyPartitionExpired(window, cutoff))
    .sort((a, b) => a.startMs - b.startMs)
    .slice(0, maxPartitions);

  const lockTimeoutMs = options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
  const preferConcurrent = options.concurrently ?? true;
  const retired: string[] = [];
  const skipped: string[] = [];

  for (const window of expired) {
    if (options.canRetirePartition !== undefined) {
      const allowed = await options.canRetirePartition(
        window.partitionName,
        window
      );
      if (!allowed) {
        skipped.push(window.partitionName);
        continue;
      }
    }
    await detachAndDropPartition(db, {
      table: window.table,
      partitionName: window.partitionName,
      lockTimeoutMs,
      preferConcurrent,
    });
    retired.push(window.partitionName);
  }

  return { partitioned: true, retired, skipped };
}

async function detachAndDropPartition(
  db: SqlClient,
  args: {
    readonly table: string;
    readonly partitionName: string;
    readonly lockTimeoutMs: number;
    readonly preferConcurrent: boolean;
  }
): Promise<void> {
  if (args.preferConcurrent) {
    try {
      await db.run(
        emitDetachMonthlyPartition({
          table: args.table,
          partitionName: args.partitionName,
          concurrently: true,
        })
      );
      await db.run(
        emitDropDetachedMonthlyPartition({
          table: args.table,
          partitionName: args.partitionName,
        })
      );
      return;
    } catch (error: unknown) {
      if (!isCannotRunInTransactionError(error)) throw error;
    }
  }
  await db.transaction(async (tx) => {
    await tx.run(emitPartitionLockTimeout(args.lockTimeoutMs));
    await tx.run(
      emitDetachMonthlyPartition({
        table: args.table,
        partitionName: args.partitionName,
        concurrently: false,
      })
    );
    await tx.run(
      emitDropDetachedMonthlyPartition({
        table: args.table,
        partitionName: args.partitionName,
      })
    );
  });
}

export async function createMonthlyPartitionedTable(
  db: SqlClient,
  spec: PartitionedTableSpec & {
    readonly strategy: MonthlyPartitionStrategy;
    readonly indexes?: readonly Omit<PartitionedIndexSpec, 'table'>[];
  },
  options: {
    readonly nowMs: number;
    readonly monthsBehind?: number;
    readonly monthsAhead?: number;
    readonly schema?: string;
    readonly lockTimeoutMs?: number;
  }
): Promise<EnsurePartitionsResult> {
  assertValidPartitionParent(spec.table);
  await db.run(
    emitCreatePartitionedTable({
      table: spec.table,
      partitionColumn: spec.partitionColumn,
      columns: spec.columns,
    })
  );
  for (const index of spec.indexes ?? []) {
    await db.run(
      emitCreatePartitionedIndex({
        ...index,
        table: spec.table,
      })
    );
  }
  return ensureMonthlyPartitions(
    db,
    {
      table: spec.table,
      column: spec.partitionColumn,
      strategy: spec.strategy,
      ...(options.monthsBehind === undefined
        ? {}
        : { monthsBehind: options.monthsBehind }),
      ...(options.monthsAhead === undefined
        ? {}
        : { monthsAhead: options.monthsAhead }),
    },
    {
      nowMs: options.nowMs,
      ...(options.schema === undefined ? {} : { schema: options.schema }),
      ...(options.lockTimeoutMs === undefined
        ? {}
        : { lockTimeoutMs: options.lockTimeoutMs }),
    }
  );
}

export async function ensureMonthlyPartitionsForPolicies(
  db: SqlClient,
  policies: readonly MonthlyPartitionPolicy[],
  options: {
    readonly nowMs: number;
    readonly schema?: string;
    readonly lockTimeoutMs?: number;
    readonly logger?: PartitionMaintenanceLogger;
  }
): Promise<{
  readonly partitionedTables: ReadonlySet<string>;
  readonly created: readonly string[];
}> {
  const partitionedTables = await findPartitionedTables(
    db,
    policies.map((policy) => policy.table),
    options.schema
  );
  if (partitionedTables.size === 0) {
    return { partitionedTables, created: [] };
  }
  const created: string[] = [];
  for (const policy of policies) {
    if (!partitionedTables.has(policy.table)) continue;
    try {
      const result = await ensureMonthlyPartitions(db, policy, {
        nowMs: options.nowMs,
        ...(options.schema === undefined ? {} : { schema: options.schema }),
        ...(options.lockTimeoutMs === undefined
          ? {}
          : { lockTimeoutMs: options.lockTimeoutMs }),
      });
      created.push(...result.created);
      if (result.created.length > 0) {
        options.logger?.info('ensured monthly postgres partitions', {
          table: policy.table,
          created: result.created,
        });
      }
    } catch (error: unknown) {
      if (!isPartitionMaintenanceRecoverableError(error)) throw error;
      options.logger?.warn('skipped monthly partition pre-creation', {
        table: policy.table,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { partitionedTables, created };
}
