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
  isCoalescableWrite,
  type ParsedWrite,
  parseCoalescableWrite,
  parseRowsCell,
  readLastInsertRowid,
  writeConflictsWithState,
} from './postgres-write-parse';

export {
  isCoalescableWrite,
  type ParsedWrite,
  parseCoalescableWrite,
  parseRowsCell,
  readLastInsertRowid,
};

const DEFAULT_MAX_WRITES_PER_STATEMENT = 16;
const MAX_COMBINED_VALUES = 2_000;
const QUIET_MICROTASK_TICKS = 4;
const MAX_SETTLE_TICKS = 16;

const DEFAULT_TIMESTAMP_COLUMNS: ReadonlySet<string> = new Set([
  'created_at',
  'updated_at',
  'deleted_at',
]);

export type PostgresWriteBatchOptions = {
  readonly maxPerStatement?: number | undefined;
  readonly timestampColumns?: ReadonlySet<string> | undefined;
};

type QueuedWrite = {
  readonly kind: 'query' | 'run';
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

function partitionWriteWave(
  wave: readonly QueuedWrite[],
  maxPerStatement: number
): QueuedWrite[][] {
  const batches: QueuedWrite[][] = [];
  let current: QueuedWrite[] = [];
  let writeTables = new Set<string>();
  let nonAppendWriteTables = new Set<string>();
  let writeReadTables = new Set<string>();
  let boundValues = 0;

  for (const item of wave) {
    const valuesCount = item.query.values.length;
    if (
      current.length > 0 &&
      (current.length >= maxPerStatement ||
        boundValues + valuesCount > MAX_COMBINED_VALUES ||
        writeConflictsWithState(item, {
          writeTables,
          nonAppendWriteTables,
          writeReadTables,
        }))
    ) {
      batches.push(current);
      current = [];
      writeTables = new Set<string>();
      nonAppendWriteTables = new Set<string>();
      writeReadTables = new Set<string>();
      boundValues = 0;
    }
    current.push(item);
    writeTables.add(item.writeTable);
    if (!item.appendOnlyInsert) nonAppendWriteTables.add(item.writeTable);
    for (const table of item.readTables) writeReadTables.add(table);
    boundValues += valuesCount;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

function buildCombinedWriteSql(
  chunk: readonly QueuedWrite[]
): Sql<Record<string, unknown>> {
  const ctes = join(
    chunk.map((item, index) =>
      item.hasReturning
        ? sql`${raw(`_w${String(index)}`)} AS (${item.query})`
        : sql`${raw(`_w${String(index)}`)} AS (${item.query} RETURNING 1 AS _c)`
    ),
    ', '
  );
  const projections = join(
    chunk.map((item, index) =>
      item.hasReturning
        ? raw(
            `(SELECT json_agg(_r) FROM _w${String(index)} AS _r) AS _r${String(index)}`
          )
        : raw(`(SELECT count(*) FROM _w${String(index)}) AS _c${String(index)}`)
    ),
    ', '
  );
  return sql<Record<string, unknown>>`WITH ${ctes} SELECT ${projections}`;
}

function cellKey(item: QueuedWrite, index: number): string {
  return item.hasReturning ? `_r${String(index)}` : `_c${String(index)}`;
}

function settleCombinedWrites(
  chunk: readonly QueuedWrite[],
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

function rejectWriteChunk(chunk: readonly QueuedWrite[], error: unknown): void {
  for (const item of chunk) item.reject(error);
}

function dispatchWriteChunk(
  db: SqlTx,
  chunk: readonly QueuedWrite[],
  timestampColumns: ReadonlySet<string>
): void {
  if (chunk.length === 1) {
    chunk[0]?.runDirect(db);
    return;
  }
  db.query(buildCombinedWriteSql(chunk)).then(
    (rows) => {
      const container = rows[0];
      const settlers =
        container === undefined
          ? null
          : settleCombinedWrites(chunk, container, timestampColumns);
      if (settlers !== null) {
        for (const settle of settlers) settle();
        return;
      }
      rejectWriteChunk(
        chunk,
        new Error('coalesced write returned malformed rows')
      );
    },
    (error: unknown) => {
      rejectWriteChunk(chunk, error);
    }
  );
}

function createQueuedWriteQuery<T extends Record<string, unknown>>(
  query: Sql<T>,
  parsed: ParsedWrite,
  resolve: (rows: T[]) => void,
  reject: (error: unknown) => void
): QueuedWrite {
  return {
    kind: 'query',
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

function createQueuedWriteRun(
  query: Sql<unknown>,
  parsed: ParsedWrite,
  resolve: (result: RunResult) => void,
  reject: (error: unknown) => void
): QueuedWrite {
  return {
    kind: 'run',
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

async function waitForQuietWriteWave(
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

function createWriteQueue(
  db: SqlTx,
  config: {
    readonly maxPerStatement: number;
    readonly timestampColumns: ReadonlySet<string>;
  }
) {
  const pending: QueuedWrite[] = [];
  let scheduled = false;
  let generation = 0;

  const flush = (): void => {
    generation += 1;
    scheduled = false;
    if (pending.length === 0) return;
    const wave = pending.splice(0);
    const chunks = partitionWriteWave(wave, config.maxPerStatement);
    for (const chunk of chunks) {
      dispatchWriteChunk(db, chunk, config.timestampColumns);
    }
  };

  const pushPending = (item: QueuedWrite): void => {
    pending.push(item);
    if (scheduled) return;
    scheduled = true;
    const gen = generation;
    void waitForQuietWriteWave(pending.length, {
      isActive: () => gen === generation && scheduled,
      pendingCount: () => pending.length,
    }).then((shouldFlush) => {
      if (shouldFlush) flush();
    });
  };

  const query = <T extends Record<string, unknown>>(
    q: Sql<T>
  ): Promise<T[]> => {
    const parsed = parseCoalescableWrite(q, 'query');
    if (parsed === null) {
      flush();
      return db.query(q);
    }
    return new Promise<T[]>((resolve, reject) => {
      pushPending(createQueuedWriteQuery(q, parsed, resolve, reject));
    });
  };

  const run = (q: Sql<unknown>): Promise<RunResult> => {
    const parsed = parseCoalescableWrite(q, 'run');
    if (parsed === null) {
      flush();
      return db.run(q);
    }
    return new Promise<RunResult>((resolve, reject) => {
      pushPending(createQueuedWriteRun(q, parsed, resolve, reject));
    });
  };

  return { flush, query, run };
}

export function withPostgresWriteBatching(
  db: SqlClient,
  options?: PostgresWriteBatchOptions
): SqlClient;
export function withPostgresWriteBatching(
  db: SqlTx,
  options?: PostgresWriteBatchOptions
): SqlTx;
export function withPostgresWriteBatching(
  db: SqlTx,
  options: PostgresWriteBatchOptions = {}
): SqlTx {
  if (!isPostgresSqlTx(db)) return db;
  const { flush, query, run } = createWriteQueue(db, {
    maxPerStatement: Math.max(
      1,
      options.maxPerStatement ?? DEFAULT_MAX_WRITES_PER_STATEMENT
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
