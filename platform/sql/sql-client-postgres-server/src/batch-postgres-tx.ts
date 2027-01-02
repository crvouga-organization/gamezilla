import {
  attachPipelinedCommit,
  hasPipelinedCommit,
  type RunResult,
  type SqlClient,
  type SqlTx,
  schedulePipelinedCommit,
} from '@platform/sql-client-shared/interface';
import {
  propagateRequestMeta,
  shouldSkipAllNullRows,
} from '@platform/sql-client-shared/statement-cache';
import { Sql } from '@platform/sql-shared/sql';
import { isCoalescableRead } from './coalesce-postgres-reads';
import { createTxChunkScheduler } from './dispatch-postgres-tx-chunks';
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
  '@platform/sql-client-postgres-server/tx-batched'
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
  readonly inTransaction?: boolean | undefined;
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
  readonly runDirect: (db: SqlTx) => Promise<void>;
};

type QueuedTxWrite = {
  readonly kind: 'write';
  readonly query: Sql<Record<string, unknown>>;
  readonly writeTable: string;
  readonly readTables: ReadonlySet<string>;
  readonly allTables: ReadonlySet<string>;
  readonly hasReturning: boolean;
  readonly skipAllNullRows?: boolean;
  readonly appendOnlyInsert: boolean;
  readonly parseCell: (
    cell: unknown,
    timestampColumns: ReadonlySet<string>
  ) => () => void;
  readonly reject: (error: unknown) => void;
  readonly runDirect: (db: SqlTx) => Promise<void>;
};

type QueuedTxItem = QueuedTxRead | QueuedTxWrite;

type TxBatchLimits = {
  readonly maxPerStatement: number;
  readonly maxWritesPerStatement: number;
  readonly timestampColumns: ReadonlySet<string>;
  readonly inTransaction: boolean;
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

function runDirectRequest<T>(
  work: Promise<T>,
  resolve: (value: T) => void,
  reject: (error: unknown) => void
): Promise<void> {
  return work.then(
    (value) => {
      resolve(value);
    },
    (error: unknown) => {
      reject(error);
      throw error;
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
    query: Sql.retype<Record<string, unknown>>(query),
    readTables: collectReadTables(query.sql),
    sqlWeight: readSqlWeight(query.sql),
    parseCell: (cell, tsCols) => {
      const rows = parseRowsCell<T>(cell, tsCols);
      return () => resolve(rows);
    },
    reject,
    runDirect: (inner) => runDirectRequest(inner.query(query), resolve, reject),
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
    query: Sql.retype<Record<string, unknown>>(query),
    writeTable: parsed.writeTable,
    readTables: parsed.readTables,
    allTables: parsed.allTables,
    hasReturning: parsed.hasReturning,
    ...(shouldSkipAllNullRows(query) ? { skipAllNullRows: true } : {}),
    appendOnlyInsert: parsed.appendOnlyInsert,
    parseCell: (cell, tsCols) => {
      const rows = parseRowsCell<T>(cell, tsCols);
      return () => resolve(rows);
    },
    reject,
    runDirect: (inner) => runDirectRequest(inner.query(query), resolve, reject),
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
    query: Sql.retype<Record<string, unknown>>(query),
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
    runDirect: (inner) => runDirectRequest(inner.run(query), resolve, reject),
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

type EnqueueTx = <T>(
  build: (
    resolve: (value: T) => void,
    reject: (error: unknown) => void
  ) => QueuedTxItem
) => Promise<T>;

function buildQueueExec(
  db: SqlTx,
  enqueue: EnqueueTx,
  afterChain: <T>(work: () => Promise<T>) => Promise<T>
) {
  return {
    query: <T extends Record<string, unknown>>(q: Sql<T>): Promise<T[]> => {
      if (isCoalescableRead(q))
        return enqueue((res, rej) => createQueuedTxRead(q, res, rej));
      const parsed = parseCoalescableWrite(q, 'query');
      if (parsed !== null)
        return enqueue((res, rej) =>
          createQueuedTxWriteQuery(q, parsed, res, rej)
        );
      return afterChain(() => db.query(q));
    },
    run: (q: Sql<unknown>): Promise<RunResult> => {
      const parsed = parseCoalescableWrite(q, 'run');
      if (parsed !== null)
        return enqueue((res, rej) =>
          createQueuedTxWriteRun(q, parsed, res, rej)
        );
      return afterChain(() => db.run(q));
    },
  };
}

function createTxQueue(db: SqlTx, limits: TxBatchLimits) {
  const pending: QueuedTxItem[] = [];
  const scheduler = createTxChunkScheduler(db, limits);
  let scheduled = false;
  let generation = 0;

  const flush = (): void => {
    generation += 1;
    scheduled = false;
    if (pending.length === 0) return;
    scheduler.dispatch(partitionTxWave(pending.splice(0), limits));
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

  const afterChain = <T>(work: () => Promise<T>): Promise<T> => {
    flush();
    return scheduler.afterChain(work);
  };

  const enqueue: EnqueueTx = (build) =>
    new Promise((resolve, reject) => pushPending(build(resolve, reject)));

  return {
    flush,
    afterChain,
    scheduleCommit: (commit: () => void) => {
      flush();
      scheduler.scheduleCommit(commit);
    },
    ...buildQueueExec(db, enqueue, afterChain),
  };
}

function resolveTxBatchLimits(
  db: SqlTx,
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
    inTransaction: options.inTransaction ?? hasPipelinedCommit(db),
  };
}

function hasDefaultBatchOptions(
  options: PostgresTransactionBatchOptions
): boolean {
  return (
    options.maxPerStatement === undefined &&
    options.maxWritesPerStatement === undefined &&
    options.timestampColumns === undefined &&
    options.inTransaction === undefined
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
      const prepared = db.prepare(q);
      return {
        query: (params) => queue.afterChain(() => prepared.query(params)),
        run: (params) => queue.afterChain(() => prepared.run(params)),
      };
    },
    transaction: (fn, mode) => queue.afterChain(() => db.transaction(fn, mode)),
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
  const queue = createTxQueue(db, resolveTxBatchLimits(db, options));
  const wrapper = buildTxWrapper(db, queue);
  if (hasPipelinedCommit(db)) {
    attachPipelinedCommit(wrapper, () => {
      queue.scheduleCommit(() => schedulePipelinedCommit(db));
    });
  }
  Reflect.set(wrapper, TX_BATCHED_SYMBOL, true);
  return propagateRequestMeta(db, wrapper);
}
