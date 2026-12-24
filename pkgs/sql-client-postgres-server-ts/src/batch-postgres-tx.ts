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
import { isCoalescableRead } from './coalesce-postgres-reads';
import { partitionTxWave } from './partition-postgres-tx-wave';
import {
  collectReadTables,
  type ParsedWrite,
  parseCoalescableWrite,
  parseRowsCell,
  readLastInsertRowid,
} from './postgres-write-parse';
import { readSqlWeight } from './read-weight';

const DEFAULT_MAX_PER_STATEMENT = 16;
const DEFAULT_MAX_WRITES_PER_STATEMENT = 16;
const QUIET_MICROTASK_TICKS = 8;
const MAX_SETTLE_TICKS = 24;

const TX_BATCHED_SYMBOL = Symbol.for(
  '@pkgs/sql-client-postgres-server-ts/tx-batched'
);

export function isPostgresTransactionBatched(db: object): boolean {
  return Reflect.get(db, TX_BATCHED_SYMBOL) === true;
}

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
  readonly readTables: ReadonlySet<string>;
  readonly allTables: ReadonlySet<string>;
  readonly hasReturning: boolean;
  readonly appendOnlyInsert: boolean;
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
    readTables: parsed.readTables,
    allTables: parsed.allTables,
    hasReturning: parsed.hasReturning,
    appendOnlyInsert: parsed.appendOnlyInsert,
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
    readTables: parsed.readTables,
    allTables: parsed.allTables,
    hasReturning: parsed.hasReturning,
    appendOnlyInsert: parsed.appendOnlyInsert,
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

function resolveTxBatchLimits(
  options: PostgresTransactionBatchOptions
): TxBatchLimits {
  return {
    maxPerStatement: Math.max(
      1,
      options.maxPerStatement ?? DEFAULT_MAX_PER_STATEMENT
    ),
    maxWritesPerStatement: Math.max(
      1,
      options.maxWritesPerStatement ?? DEFAULT_MAX_WRITES_PER_STATEMENT
    ),
    timestampColumns: options.timestampColumns ?? DEFAULT_TIMESTAMP_COLUMNS,
  };
}

function hasDefaultBatchOptions(
  options: PostgresTransactionBatchOptions
): boolean {
  return (
    options.maxPerStatement === undefined &&
    options.maxWritesPerStatement === undefined &&
    options.timestampColumns === undefined
  );
}

function buildTxWrapper(
  db: SqlTx,
  queue: ReturnType<typeof createTxQueue>
): SqlTx {
  const base: SqlTx = {
    ...('dbScope' in db && db.dbScope !== undefined
      ? { dbScope: db.dbScope }
      : {}),
    query: queue.query,
    run: queue.run,
  };
  if (!isFullSqlClient(db)) return base;
  const full: SqlClient = {
    ...base,
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (q) => {
      queue.flush();
      return db.prepare(q);
    },
    transaction: (fn, mode) => {
      queue.flush();
      return db.transaction(fn, mode);
    },
  };
  return full;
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
  if (isPostgresTransactionBatched(db) && hasDefaultBatchOptions(options)) {
    return db;
  }
  const queue = createTxQueue(db, resolveTxBatchLimits(options));
  const wrapper = buildTxWrapper(db, queue);
  if (hasPipelinedCommit(db)) {
    attachPipelinedCommit(wrapper, () => {
      queue.flush();
      schedulePipelinedCommit(db);
    });
  }
  Reflect.set(wrapper, TX_BATCHED_SYMBOL, true);
  return propagateRequestMeta(db, wrapper);
}
