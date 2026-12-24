import {
  attachPipelinedCommit,
  hasPipelinedCommit,
  type RunResult,
  type SqlClient,
  type SqlTx,
  schedulePipelinedCommit,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { join, raw, retypeSql } from '@pkgs/sql-root-shared-ts/sql';
import {
  type ParsedWrite,
  parseCoalescableWrite,
  parseRowsCell,
  readLastInsertRowid,
} from './batch-postgres-writes';
import { isCoalescableRead } from './coalesce-postgres-reads';
import { MAX_COMBINED_SQL_WEIGHT, readSqlWeight } from './read-weight';

const DEFAULT_MAX_PER_STATEMENT = 16;
const DEFAULT_MAX_WRITES_PER_STATEMENT = 8;
const MAX_COMBINED_VALUES = 2_000;
const QUIET_MICROTASK_TICKS = 8;
const MAX_SETTLE_TICKS = 24;

const TABLE_REF_RE =
  /\b(?:from|join|into|update)\s+(?:only\s+)?(?:"?([a-z_][a-z0-9_]*)"?\.)?"?([a-z_][a-z0-9_]*)"?\b/gi;
const COMMA_JOIN_RE =
  /\bfrom\s+(?:only\s+)?(?:"?[a-z_][a-z0-9_]*"?\.)?"?[a-z_][a-z0-9_]*"?(?:\s+(?:as\s+)?[a-z_][a-z0-9_]*)?\s*,/i;
const SKIPPED_TABLE_KEYWORDS: ReadonlySet<string> = new Set([
  'only',
  'lateral',
  'select',
  'values',
  'set',
  'default',
  'nothing',
]);

const DEFAULT_TIMESTAMP_COLUMNS: ReadonlySet<string> = new Set([
  'created_at',
  'updated_at',
  'deleted_at',
]);

export type PostgresTransactionBatchOptions = {
  readonly maxPerStatement?: number | undefined;
  readonly maxWritesPerStatement?: number | undefined;
  readonly timestampColumns?: ReadonlySet<string> | undefined;
};

type QueuedTxRead = {
  readonly kind: 'read';
  readonly query: Sql<Record<string, unknown>>;
  readonly readTables: ReadonlySet<string> | null;
  readonly sqlWeight: number;
  readonly parseCell: (
    cell: unknown,
    timestampColumns: ReadonlySet<string>
  ) => () => void;
  readonly reject: (error: unknown) => void;
  readonly runDirect: (db: SqlTx) => void;
};

type QueuedTxWrite = {
  readonly kind: 'write';
  readonly query: Sql<Record<string, unknown>>;
  readonly writeTable: string;
  readonly allTables: ReadonlySet<string>;
  readonly hasReturning: boolean;
  readonly parseCell: (
    cell: unknown,
    timestampColumns: ReadonlySet<string>
  ) => () => void;
  readonly reject: (error: unknown) => void;
  readonly runDirect: (db: SqlTx) => void;
};

type QueuedTxItem = QueuedTxRead | QueuedTxWrite;

type TxBatchLimits = {
  readonly maxPerStatement: number;
  readonly maxWritesPerStatement: number;
  readonly timestampColumns: ReadonlySet<string>;
};

function collectReadTables(querySql: string): ReadonlySet<string> | null {
  const stripped = querySql.replace(/'(?:''|[^'])*'/g, "''");
  if (COMMA_JOIN_RE.test(stripped)) return null;
  const tables = new Set<string>();
  for (const match of stripped.matchAll(TABLE_REF_RE)) {
    const table = match[2]?.toLowerCase();
    if (table !== undefined && !SKIPPED_TABLE_KEYWORDS.has(table)) {
      tables.add(table);
    }
  }
  return tables;
}

function isPostgresSqlTx(db: SqlTx): boolean {
  return 'dbScope' in db && db.dbScope !== undefined;
}

function isFullSqlClient(db: SqlTx): db is SqlClient {
  return (
    'connect' in db &&
    typeof db.connect === 'function' &&
    'disconnect' in db &&
    typeof db.disconnect === 'function' &&
    'prepare' in db &&
    typeof db.prepare === 'function' &&
    'transaction' in db &&
    typeof db.transaction === 'function'
  );
}

function readConflictsWithWrites(
  item: QueuedTxRead,
  writeTables: ReadonlySet<string>
): boolean {
  if (writeTables.size === 0) return false;
  if (item.readTables === null) return true;
  for (const table of item.readTables) {
    if (writeTables.has(table)) return true;
  }
  return false;
}

function writeConflictsWithWrites(
  item: QueuedTxWrite,
  writeTables: ReadonlySet<string>,
  allWriteTables: ReadonlySet<string>
): boolean {
  if (allWriteTables.has(item.writeTable)) return true;
  for (const table of item.allTables) {
    if (writeTables.has(table)) return true;
  }
  return false;
}

type BatchAccumulator = {
  items: QueuedTxItem[];
  writeTables: Set<string>;
  allWriteTables: Set<string>;
  writeCount: number;
  boundValues: number;
  readWeight: number;
};

function emptyBatchAccumulator(): BatchAccumulator {
  return {
    items: [],
    writeTables: new Set<string>(),
    allWriteTables: new Set<string>(),
    writeCount: 0,
    boundValues: 0,
    readWeight: 0,
  };
}

function itemConflictsWithAccumulator(
  acc: BatchAccumulator,
  item: QueuedTxItem
): boolean {
  if (item.kind === 'read') {
    return readConflictsWithWrites(item, acc.writeTables);
  }
  return writeConflictsWithWrites(item, acc.writeTables, acc.allWriteTables);
}

function itemExceedsAccumulatorLimits(
  acc: BatchAccumulator,
  item: QueuedTxItem,
  limits: Pick<TxBatchLimits, 'maxPerStatement' | 'maxWritesPerStatement'>
): boolean {
  if (acc.items.length >= limits.maxPerStatement) return true;
  if (item.kind === 'write' && acc.writeCount >= limits.maxWritesPerStatement) {
    return true;
  }
  if (acc.boundValues + item.query.values.length > MAX_COMBINED_VALUES) {
    return true;
  }
  return (
    item.kind === 'read' &&
    acc.readWeight > 0 &&
    acc.readWeight + item.sqlWeight > MAX_COMBINED_SQL_WEIGHT
  );
}

function appendToAccumulator(acc: BatchAccumulator, item: QueuedTxItem): void {
  acc.items.push(item);
  acc.boundValues += item.query.values.length;
  if (item.kind === 'read') {
    acc.readWeight += item.sqlWeight;
    return;
  }
  acc.writeCount += 1;
  acc.writeTables.add(item.writeTable);
  for (const table of item.allTables) acc.allWriteTables.add(table);
}

function partitionTxWave(
  wave: readonly QueuedTxItem[],
  limits: Pick<TxBatchLimits, 'maxPerStatement' | 'maxWritesPerStatement'>
): QueuedTxItem[][] {
  const batches: QueuedTxItem[][] = [];
  let acc = emptyBatchAccumulator();

  for (const item of wave) {
    if (
      acc.items.length > 0 &&
      (itemConflictsWithAccumulator(acc, item) ||
        itemExceedsAccumulatorLimits(acc, item, limits))
    ) {
      batches.push(acc.items);
      acc = emptyBatchAccumulator();
    }
    appendToAccumulator(acc, item);
  }
  if (acc.items.length > 0) batches.push(acc.items);
  return batches;
}

function cteForItem(item: QueuedTxItem, index: number): Sql<unknown> {
  if (item.kind === 'read') {
    return sql`${raw(`_b${String(index)}`)} AS MATERIALIZED (${item.query})`;
  }
  return item.hasReturning
    ? sql`${raw(`_w${String(index)}`)} AS (${item.query})`
    : sql`${raw(`_w${String(index)}`)} AS (${item.query} RETURNING 1 AS _c)`;
}

function projectionForItem(item: QueuedTxItem, index: number): Sql<unknown> {
  if (item.kind === 'read') {
    return raw(
      `(SELECT jsonb_agg(_r) FROM _b${String(index)} AS _r) AS _r${String(index)}`
    );
  }
  return item.hasReturning
    ? raw(
        `(SELECT jsonb_agg(_r) FROM _w${String(index)} AS _r) AS _r${String(index)}`
      )
    : raw(`(SELECT count(*) FROM _w${String(index)}) AS _c${String(index)}`);
}

function cellKey(item: QueuedTxItem, index: number): string {
  if (item.kind === 'read' || item.hasReturning) return `_r${String(index)}`;
  return `_c${String(index)}`;
}

function buildCombinedTxSql(
  chunk: readonly QueuedTxItem[]
): Sql<Record<string, unknown>> {
  const ctes = join(
    chunk.map((item, index) => cteForItem(item, index)),
    ', '
  );
  const projections = join(
    chunk.map((item, index) => projectionForItem(item, index)),
    ', '
  );
  return sql<Record<string, unknown>>`WITH ${ctes} SELECT ${projections}`;
}

function settleCombinedTxChunk(
  chunk: readonly QueuedTxItem[],
  container: Record<string, unknown>,
  timestampColumns: ReadonlySet<string>
): (() => void)[] | null {
  const settlers: (() => void)[] = [];
  try {
    for (let index = 0; index < chunk.length; index += 1) {
      const item = chunk[index];
      if (item === undefined) continue;
      settlers.push(
        item.parseCell(container[cellKey(item, index)], timestampColumns)
      );
    }
  } catch {
    return null;
  }
  return settlers;
}

function rejectTxChunk(chunk: readonly QueuedTxItem[], error: unknown): void {
  for (const item of chunk) item.reject(error);
}

function dispatchTxChunk(
  db: SqlTx,
  chunk: readonly QueuedTxItem[],
  timestampColumns: ReadonlySet<string>
): void {
  if (chunk.length === 1) {
    chunk[0]?.runDirect(db);
    return;
  }
  db.query(buildCombinedTxSql(chunk)).then(
    (rows) => {
      const container = rows[0];
      const settlers =
        container === undefined
          ? null
          : settleCombinedTxChunk(chunk, container, timestampColumns);
      if (settlers !== null) {
        for (const settle of settlers) settle();
        return;
      }
      rejectTxChunk(
        chunk,
        new Error('coalesced transaction batch returned malformed rows')
      );
    },
    (error: unknown) => {
      rejectTxChunk(chunk, error);
    }
  );
}

function createQueuedTxRead<T extends Record<string, unknown>>(
  query: Sql<T>,
  resolve: (rows: T[]) => void,
  reject: (error: unknown) => void
): QueuedTxRead {
  return {
    kind: 'read',
    query: retypeSql<Record<string, unknown>>(query),
    readTables: collectReadTables(query.sql),
    sqlWeight: readSqlWeight(query.sql),
    parseCell: (cell, tsCols) => {
      const rows = parseRowsCell<T>(cell, tsCols);
      return () => resolve(rows);
    },
    reject,
    runDirect: (inner) => {
      inner.query(query).then(resolve, reject);
    },
  };
}

function createQueuedTxWriteQuery<T extends Record<string, unknown>>(
  query: Sql<T>,
  parsed: ParsedWrite,
  resolve: (rows: T[]) => void,
  reject: (error: unknown) => void
): QueuedTxWrite {
  return {
    kind: 'write',
    query: retypeSql<Record<string, unknown>>(query),
    writeTable: parsed.writeTable,
    allTables: parsed.allTables,
    hasReturning: parsed.hasReturning,
    parseCell: (cell, tsCols) => {
      const rows = parseRowsCell<T>(cell, tsCols);
      return () => resolve(rows);
    },
    reject,
    runDirect: (inner) => {
      inner.query(query).then(resolve, reject);
    },
  };
}

function createQueuedTxWriteRun(
  query: Sql<unknown>,
  parsed: ParsedWrite,
  resolve: (result: RunResult) => void,
  reject: (error: unknown) => void
): QueuedTxWrite {
  return {
    kind: 'write',
    query: retypeSql<Record<string, unknown>>(query),
    writeTable: parsed.writeTable,
    allTables: parsed.allTables,
    hasReturning: parsed.hasReturning,
    parseCell: (cell, tsCols) => {
      if (parsed.hasReturning) {
        const rows = parseRowsCell<Record<string, unknown>>(cell, tsCols);
        const result: RunResult = {
          changes: rows.length,
          lastInsertRowid: readLastInsertRowid(rows),
        };
        return () => resolve(result);
      }
      const changes = Number(cell ?? 0);
      return () => resolve({ changes, lastInsertRowid: 0 });
    },
    reject,
    runDirect: (inner) => {
      inner.run(query).then(resolve, reject);
    },
  };
}

async function waitForQuietTxWave(
  initialCount: number,
  state: {
    readonly isActive: () => boolean;
    readonly pendingCount: () => number;
  }
): Promise<boolean> {
  let lastSeenCount = initialCount;
  let quietTicks = 0;
  for (let tick = 0; tick < MAX_SETTLE_TICKS; tick += 1) {
    await Promise.resolve();
    const count = state.pendingCount();
    if (!state.isActive() || count === 0) return false;
    if (count > lastSeenCount) {
      lastSeenCount = count;
      quietTicks = 0;
    } else {
      quietTicks += 1;
    }
    if (quietTicks >= QUIET_MICROTASK_TICKS) break;
  }
  return state.isActive() && state.pendingCount() > 0;
}

function createTxQueue(db: SqlTx, limits: TxBatchLimits) {
  const pending: QueuedTxItem[] = [];
  let scheduled = false;
  let generation = 0;

  const flush = (): void => {
    generation += 1;
    scheduled = false;
    if (pending.length === 0) return;
    const wave = pending.splice(0);
    const chunks = partitionTxWave(wave, limits);
    for (const chunk of chunks) {
      dispatchTxChunk(db, chunk, limits.timestampColumns);
    }
  };

  const pushPending = (item: QueuedTxItem): void => {
    pending.push(item);
    if (scheduled) return;
    scheduled = true;
    const gen = generation;
    void waitForQuietTxWave(pending.length, {
      isActive: () => gen === generation && scheduled,
      pendingCount: () => pending.length,
    }).then((shouldFlush) => {
      if (shouldFlush) flush();
    });
  };

  const query = <T extends Record<string, unknown>>(
    q: Sql<T>
  ): Promise<T[]> => {
    if (isCoalescableRead(q)) {
      return new Promise<T[]>((resolve, reject) => {
        pushPending(createQueuedTxRead(q, resolve, reject));
      });
    }
    const parsedWrite = parseCoalescableWrite(q, 'query');
    if (parsedWrite !== null) {
      return new Promise<T[]>((resolve, reject) => {
        pushPending(createQueuedTxWriteQuery(q, parsedWrite, resolve, reject));
      });
    }
    flush();
    return db.query(q);
  };

  const run = (q: Sql<unknown>): Promise<RunResult> => {
    const parsedWrite = parseCoalescableWrite(q, 'run');
    if (parsedWrite !== null) {
      return new Promise<RunResult>((resolve, reject) => {
        pushPending(createQueuedTxWriteRun(q, parsedWrite, resolve, reject));
      });
    }
    flush();
    return db.run(q);
  };

  return { flush, query, run };
}

export function withPostgresTransactionBatching(
  db: SqlClient,
  options?: PostgresTransactionBatchOptions
): SqlClient;
export function withPostgresTransactionBatching(
  db: SqlTx,
  options?: PostgresTransactionBatchOptions
): SqlTx;
export function withPostgresTransactionBatching(
  db: SqlTx,
  options: PostgresTransactionBatchOptions = {}
): SqlTx {
  if (!isPostgresSqlTx(db)) return db;
  const { flush, query, run } = createTxQueue(db, {
    maxPerStatement: Math.max(
      1,
      options.maxPerStatement ?? DEFAULT_MAX_PER_STATEMENT
    ),
    maxWritesPerStatement: Math.max(
      1,
      options.maxWritesPerStatement ?? DEFAULT_MAX_WRITES_PER_STATEMENT
    ),
    timestampColumns: options.timestampColumns ?? DEFAULT_TIMESTAMP_COLUMNS,
  });
  const base: SqlTx = {
    ...('dbScope' in db && db.dbScope !== undefined
      ? { dbScope: db.dbScope }
      : {}),
    query,
    run,
  };
  const fullClient = (client: SqlClient): SqlClient => ({
    ...base,
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (q) => {
      flush();
      return client.prepare(q);
    },
    transaction: (fn, mode) => {
      flush();
      return client.transaction(fn, mode);
    },
  });
  const wrapper: SqlTx = isFullSqlClient(db) ? fullClient(db) : base;
  if (hasPipelinedCommit(db)) {
    attachPipelinedCommit(wrapper, () => {
      flush();
      schedulePipelinedCommit(db);
    });
  }
  return propagateRequestMeta(db, wrapper);
}
