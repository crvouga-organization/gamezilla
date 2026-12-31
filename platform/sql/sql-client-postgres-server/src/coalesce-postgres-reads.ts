import {
  attachPipelinedCommit,
  attachSnapshotCompanion,
  hasPipelinedCommit,
  type SnapshotCompanionResult,
  type SqlClient,
  schedulePipelinedCommit,
} from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import { isTransientConflict } from '@platform/sql-client-shared/transient-conflict';
import sql, { join, raw, Sql } from '@platform/sql-shared/sql';
import { chunkReadWave } from './read-wave-chunking';

const DEFAULT_READ_LANES = 5;
const DEFAULT_MAX_PER_STATEMENT = 16;
const MAX_SINGLE_COALESCED_VALUES = 64;
const QUIET_MICROTASK_TICKS = 8;
const MAX_SETTLE_TICKS = 24;

const READ_HEAD = /^\s*(?:select|with)\b/i;
const UNSAFE_READ_CLAUSES =
  /\b(?:insert|update|delete|merge|for\s+(?:no\s+key\s+)?update|for\s+(?:key\s+)?share|nextval|setval|set_config|pg_(?:try_)?advisory\w*)\b/i;
const PG_TIMESTAMPTZ_JSON_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?[+-]\d{2}:\d{2}$/;

const DEFAULT_TIMESTAMP_COLUMNS: ReadonlySet<string> = new Set([
  'created_at',
  'updated_at',
  'deleted_at',
]);

export type PostgresReadBatchOptions = {
  readonly lanes?: number | undefined;
  readonly maxPerStatement?: number | undefined;
  readonly timestampColumns?: ReadonlySet<string> | undefined;
  readonly fallbackIndividually?: boolean | undefined;
};

type QueuedCompanion = {
  readonly key: string;
  readonly query: Sql<Record<string, unknown>>;
};

type QueuedRead = {
  readonly query: Sql<Record<string, unknown>>;
  readonly companion?: QueuedCompanion | undefined;
  readonly parseCell: (
    cell: unknown,
    companionCell: unknown,
    timestampColumns: ReadonlySet<string>
  ) => () => void;
  readonly reject: (error: unknown) => void;
  readonly runDirect: (db: SqlClient, finish: () => void) => void;
};

function isPostgresSqlClient(db: SqlClient): boolean {
  return 'dbScope' in db && db.dbScope !== undefined;
}

export function isCoalescableRead(query: Sql<unknown>): boolean {
  const text = query.sql;
  return (
    query.values.length <= MAX_SINGLE_COALESCED_VALUES &&
    READ_HEAD.test(text) &&
    !UNSAFE_READ_CLAUSES.test(text) &&
    !text.includes(';') &&
    !text.includes('--') &&
    !text.includes('/*')
  );
}

function isTimestampColumn(
  column: string,
  timestampColumns: ReadonlySet<string>
): boolean {
  return timestampColumns.has(column) || column.endsWith('_at');
}

function isRowRecord<T extends Record<string, unknown>>(
  value: unknown
): value is T {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hydrateRow<T extends Record<string, unknown>>(
  row: unknown,
  timestampColumns: ReadonlySet<string>
): T {
  if (!isRowRecord<T>(row)) {
    throw new Error('coalesced read returned a non-object row');
  }
  let overrides: Record<string, unknown> | null = null;
  for (const [key, value] of Object.entries(row)) {
    if (
      typeof value === 'string' &&
      isTimestampColumn(key, timestampColumns) &&
      PG_TIMESTAMPTZ_JSON_RE.test(value)
    ) {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) {
        overrides ??= {};
        overrides[key] = parsed;
      }
    }
  }
  return overrides === null ? row : { ...row, ...overrides };
}

function parseRowsCell<T extends Record<string, unknown>>(
  cell: unknown,
  timestampColumns: ReadonlySet<string>
): T[] {
  if (cell === null || cell === undefined) return [];
  const parsed: unknown = typeof cell === 'string' ? JSON.parse(cell) : cell;
  if (!Array.isArray(parsed)) {
    throw new Error('coalesced read cell is not an array');
  }
  return parsed.map((row) => hydrateRow<T>(row, timestampColumns));
}

function collectChunkCompanions(chunk: readonly QueuedRead[]): {
  readonly companions: readonly QueuedCompanion[];
  readonly indexByKey: ReadonlyMap<string, number>;
} {
  const companions: QueuedCompanion[] = [];
  const indexByKey = new Map<string, number>();
  for (const item of chunk) {
    const companion = item.companion;
    if (companion === undefined || indexByKey.has(companion.key)) continue;
    indexByKey.set(companion.key, companions.length);
    companions.push(companion);
  }
  return { companions, indexByKey };
}

function buildCombinedReadSql(
  chunk: readonly QueuedRead[],
  companions: readonly QueuedCompanion[]
): Sql<Record<string, unknown>> {
  const cteParts = chunk
    .map(
      (item, index) =>
        sql`${raw(`_b${String(index)}`)} AS MATERIALIZED (${item.query})`
    )
    .concat(
      companions.map(
        (companion, index) =>
          sql`${raw(`_c${String(index)}`)} AS MATERIALIZED (${companion.query})`
      )
    );
  const projectionParts = chunk
    .map((_, index) =>
      raw(
        `(SELECT json_agg(_r) FROM _b${String(index)} AS _r) AS _r${String(index)}`
      )
    )
    .concat(
      companions.map((_, index) =>
        raw(
          `(SELECT json_agg(_r) FROM _c${String(index)} AS _r) AS _c${String(index)}`
        )
      )
    );
  const ctes = join(cteParts, ', ');
  const projections = join(projectionParts, ', ');
  return sql<Record<string, unknown>>`WITH ${ctes} SELECT ${projections}`;
}

type FlightTracker = {
  readonly begin: () => () => void;
  readonly count: () => number;
};

function createFlightTracker(): FlightTracker {
  let active = 0;
  return {
    begin: () => {
      active += 1;
      let done = false;
      return () => {
        if (done) return;
        done = true;
        active = Math.max(0, active - 1);
      };
    },
    count: () => active,
  };
}

function runIndividually(
  db: SqlClient,
  chunk: readonly QueuedRead[],
  flights: FlightTracker
): void {
  for (const item of chunk) {
    const finish = flights.begin();
    item.runDirect(db, finish);
  }
}

function settleCombinedRows(
  chunk: readonly QueuedRead[],
  companionIndexByKey: ReadonlyMap<string, number>,
  container: Record<string, unknown>,
  timestampColumns: ReadonlySet<string>
): (() => void)[] | null {
  const settlers: (() => void)[] = [];
  try {
    for (let index = 0; index < chunk.length; index += 1) {
      const item = chunk[index];
      if (item === undefined) continue;
      const companionIndex =
        item.companion === undefined
          ? undefined
          : companionIndexByKey.get(item.companion.key);
      const companionCell =
        companionIndex === undefined
          ? undefined
          : container[`_c${String(companionIndex)}`];
      settlers.push(
        item.parseCell(
          container[`_r${String(index)}`],
          companionCell,
          timestampColumns
        )
      );
    }
  } catch {
    return null;
  }
  return settlers;
}

type ReadQueueConfig = {
  readonly lanes: number;
  readonly maxPerStatement: number;
  readonly timestampColumns: ReadonlySet<string>;
  readonly fallbackIndividually: boolean;
};

function rejectChunk(chunk: readonly QueuedRead[], error: unknown): void {
  for (const item of chunk) item.reject(error);
}

function dispatchChunk(
  db: SqlClient,
  chunk: readonly QueuedRead[],
  flights: FlightTracker,
  config: ReadQueueConfig
): void {
  const { companions, indexByKey } = collectChunkCompanions(chunk);
  if (chunk.length === 1 && companions.length === 0) {
    runIndividually(db, chunk, flights);
    return;
  }
  const finish = flights.begin();
  const failOrFallback = (error: unknown, allowFallback: boolean): void => {
    if (!allowFallback || !config.fallbackIndividually) {
      rejectChunk(chunk, error);
      return;
    }
    runIndividually(db, chunk, flights);
  };
  db.query(buildCombinedReadSql(chunk, companions)).then(
    (rows) => {
      finish();
      const container = rows[0];
      const settlers =
        container === undefined
          ? null
          : settleCombinedRows(
              chunk,
              indexByKey,
              container,
              config.timestampColumns
            );
      if (settlers !== null) {
        for (const settle of settlers) settle();
        return;
      }
      failOrFallback(new Error('coalesced read returned malformed rows'), true);
    },
    (error: unknown) => {
      finish();
      failOrFallback(error, !isTransientConflict(error));
    }
  );
}

function createQueuedRead<T extends Record<string, unknown>>(
  query: Sql<T>,
  resolve: (rows: T[]) => void,
  reject: (error: unknown) => void
): QueuedRead {
  return {
    query: Sql.retype<Record<string, unknown>>(query),
    parseCell: (cell, _companionCell, tsCols) => {
      const rows = parseRowsCell<T>(cell, tsCols);
      return () => resolve(rows);
    },
    reject,
    runDirect: (inner, finish) => {
      inner.query(query).then(
        (rows) => {
          finish();
          resolve(rows);
        },
        (error: unknown) => {
          finish();
          reject(error);
        }
      );
    },
  };
}

function companionKey(query: Sql<unknown>): string {
  return `${query.sql}\u0000${JSON.stringify(query.values)}`;
}

function createQueuedCompanionRead<
  T extends Record<string, unknown>,
  C extends Record<string, unknown>,
>(
  query: Sql<T>,
  companion: Sql<C>,
  resolve: (result: SnapshotCompanionResult<T, C>) => void,
  reject: (error: unknown) => void
): QueuedRead {
  return {
    query: Sql.retype<Record<string, unknown>>(query),
    companion: {
      key: companionKey(companion),
      query: Sql.retype<Record<string, unknown>>(companion),
    },
    parseCell: (cell, companionCell, tsCols) => {
      const rows = parseRowsCell<T>(cell, tsCols);
      const companionRows = parseRowsCell<C>(companionCell, tsCols);
      return () => resolve({ rows, companion: companionRows });
    },
    reject,
    runDirect: (inner, finish) => {
      inner.query(query).then(
        (rows) => {
          finish();
          resolve({ rows, companion: null });
        },
        (error: unknown) => {
          finish();
          reject(error);
        }
      );
    },
  };
}

async function waitForQuietWave(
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

function createReadQueue(db: SqlClient, config: ReadQueueConfig) {
  const pending: QueuedRead[] = [];
  const flights = createFlightTracker();
  let scheduled = false;
  let generation = 0;

  const flush = (): void => {
    generation += 1;
    scheduled = false;
    if (pending.length === 0) return;
    const wave = pending.splice(0);
    const lanes = Math.max(1, config.lanes - flights.count());
    const chunks = chunkReadWave(wave, lanes, config.maxPerStatement);
    if (process.env.DUMPSQL) console.error('WAVE', wave.length, 'lanes', lanes, 'chunks', chunks.map(c=>c.map(i=>i.query.values.length+':'+i.query.sql.replace(/\s+/g,' ').slice(0,60))));
    for (const chunk of chunks) dispatchChunk(db, chunk, flights, config);
  };

  const pushPending = (item: QueuedRead): void => {
    pending.push(item);
    if (scheduled) return;
    scheduled = true;
    const gen = generation;
    void waitForQuietWave(pending.length, {
      isActive: () => gen === generation && scheduled,
      pendingCount: () => pending.length,
    }).then((shouldFlush) => {
      if (shouldFlush) flush();
    });
  };

  const enqueue = <T extends Record<string, unknown>>(
    query: Sql<T>
  ): Promise<T[]> => {
    if (!isCoalescableRead(query)) {
      if (process.env.DUMPSQL) console.error('DIRECT', query.values.length, query.sql.replace(/\s+/g,' ').slice(0,60));
      if (UNSAFE_READ_CLAUSES.test(query.sql)) flush();
      return db.query(query);
    }
    return new Promise<T[]>((resolve, reject) => {
      pushPending(createQueuedRead(query, resolve, reject));
    });
  };

  const enqueueWithCompanion = <
    T extends Record<string, unknown>,
    C extends Record<string, unknown>,
  >(
    query: Sql<T>,
    companion: Sql<C>
  ): Promise<SnapshotCompanionResult<T, C>> => {
    if (!isCoalescableRead(query) || !isCoalescableRead(companion)) {
      if (UNSAFE_READ_CLAUSES.test(query.sql)) flush();
      return db.query(query).then((rows) => ({ rows, companion: null }));
    }
    return new Promise<SnapshotCompanionResult<T, C>>((resolve, reject) => {
      pushPending(createQueuedCompanionRead(query, companion, resolve, reject));
    });
  };

  return { flush, enqueue, enqueueWithCompanion };
}

export function withPostgresReadBatching(
  db: SqlClient,
  options: PostgresReadBatchOptions = {}
): SqlClient {
  if (!isPostgresSqlClient(db)) return db;
  const { flush, enqueue, enqueueWithCompanion } = createReadQueue(db, {
    lanes: Math.max(1, options.lanes ?? DEFAULT_READ_LANES),
    maxPerStatement: Math.max(
      1,
      options.maxPerStatement ?? DEFAULT_MAX_PER_STATEMENT
    ),
    timestampColumns: options.timestampColumns ?? DEFAULT_TIMESTAMP_COLUMNS,
    fallbackIndividually: options.fallbackIndividually ?? true,
  });
  const wrapper: SqlClient = {
    ...('dbScope' in db && db.dbScope !== undefined
      ? { dbScope: db.dbScope }
      : {}),
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: enqueue,
    run: (query) => {
      flush();
      return db.run(query);
    },
    prepare: (query) => db.prepare(query),
    transaction: (fn, mode) => {
      flush();
      return db.transaction(fn, mode);
    },
  };
  if (hasPipelinedCommit(db)) {
    attachPipelinedCommit(wrapper, () => {
      flush();
      schedulePipelinedCommit(db);
    });
  }
  return attachSnapshotCompanion(
    propagateRequestMeta(db, wrapper),
    enqueueWithCompanion
  );
}
