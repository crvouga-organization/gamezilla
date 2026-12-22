import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { isTransientConflict } from '@pkgs/sql-client-root-shared-ts/transient-conflict';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { join, raw, retypeSql } from '@pkgs/sql-root-shared-ts/sql';

const DEFAULT_READ_LANES = 5;
const DEFAULT_MAX_PER_STATEMENT = 12;
const MAX_SINGLE_COALESCED_VALUES = 64;
const MAX_COMBINED_VALUES = 2_000;
const MAX_COMBINED_SQL_WEIGHT = 8_000;
const HEAVY_READ_WEIGHT = 1_000;
const CTE_WEIGHT_PENALTY = 600;
const QUIET_MICROTASK_TICKS = 8;
const MAX_SETTLE_TICKS = 24;

const READ_HEAD = /^\s*(?:select|with)\b/i;
const WITH_HEAD = /^\s*with\b/i;
const WHITESPACE_RUN = /\s+/g;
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

type QueuedRead = {
  readonly query: Sql<Record<string, unknown>>;
  readonly parseCell: (
    cell: unknown,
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

function buildCombinedReadSql(
  chunk: readonly QueuedRead[]
): Sql<Record<string, unknown>> {
  const ctes = join(
    chunk.map(
      (item, index) =>
        sql`${raw(`_b${String(index)}`)} AS MATERIALIZED (${item.query})`
    ),
    ', '
  );
  const projections = join(
    chunk.map((_, index) =>
      raw(
        `(SELECT jsonb_agg(_r) FROM _b${String(index)} AS _r) AS _r${String(index)}`
      )
    ),
    ', '
  );
  return sql<Record<string, unknown>>`WITH ${ctes} SELECT ${projections}`;
}

const WINDOW_CLAUSE = /\bover\s*\(/i;
const UNION_CLAUSE = /\bunion\b/gi;
const JOIN_CLAUSE = /\bjoin\b/gi;
const WINDOW_WEIGHT_PENALTY = 600;
const UNION_WEIGHT_PENALTY = 300;
const JOIN_WEIGHT_PENALTY = 150;

function countMatches(text: string, pattern: RegExp): number {
  let count = 0;
  for (const _ of text.matchAll(pattern)) count += 1;
  return count;
}

type WeightedChunk = {
  readonly items: QueuedRead[];
  boundValues: number;
  sqlWeight: number;
  balanceWeight: number;
};

type WeightedRead = {
  readonly item: QueuedRead;
  readonly index: number;
  readonly values: number;
  readonly sqlWeight: number;
  readonly balanceWeight: number;
};

function readSqlWeight(text: string): number {
  const compactLength = text.replace(WHITESPACE_RUN, ' ').trim().length;
  return compactLength + (WITH_HEAD.test(text) ? CTE_WEIGHT_PENALTY : 0);
}

export function estimateReadWeight(query: Sql<unknown>): number {
  const text = query.sql;
  let weight = readSqlWeight(text);
  if (WINDOW_CLAUSE.test(text)) weight += WINDOW_WEIGHT_PENALTY;
  weight += Math.min(
    900,
    countMatches(text, UNION_CLAUSE) * UNION_WEIGHT_PENALTY
  );
  weight += Math.min(
    600,
    countMatches(text, JOIN_CLAUSE) * JOIN_WEIGHT_PENALTY
  );
  return weight;
}

function chooseChunk(
  buckets: readonly WeightedChunk[],
  entry: WeightedRead,
  chunkLimit: number
): WeightedChunk | undefined {
  let chosen: WeightedChunk | undefined;
  for (const bucket of buckets) {
    if (bucket.items.length >= chunkLimit) continue;
    if (bucket.boundValues + entry.values > MAX_COMBINED_VALUES) continue;
    if (
      bucket.items.length > 0 &&
      bucket.sqlWeight + entry.sqlWeight > MAX_COMBINED_SQL_WEIGHT
    ) {
      continue;
    }
    if (
      chosen === undefined ||
      bucket.balanceWeight < chosen.balanceWeight ||
      (bucket.balanceWeight === chosen.balanceWeight &&
        bucket.items.length < chosen.items.length)
    ) {
      chosen = bucket;
    }
  }
  return chosen;
}

function chunkSequentially(
  weighted: readonly WeightedRead[],
  chunkLimit: number
): QueuedRead[][] {
  const chunks: QueuedRead[][] = [];
  let current: QueuedRead[] = [];
  let boundValues = 0;
  let sqlWeight = 0;
  for (const entry of weighted) {
    if (
      current.length > 0 &&
      (current.length >= chunkLimit ||
        boundValues + entry.values > MAX_COMBINED_VALUES ||
        sqlWeight + entry.sqlWeight > MAX_COMBINED_SQL_WEIGHT)
    ) {
      chunks.push(current);
      current = [];
      boundValues = 0;
      sqlWeight = 0;
    }
    current.push(entry.item);
    boundValues += entry.values;
    sqlWeight += entry.sqlWeight;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function chunkByWeight(
  weighted: readonly WeightedRead[],
  targetChunks: number,
  maxPerStatement: number
): QueuedRead[][] {
  assert.positiveInteger(
    targetChunks,
    'read wave targetChunks must be a positive integer'
  );
  const buckets: WeightedChunk[] = Array.from({ length: targetChunks }, () => ({
    items: [],
    boundValues: 0,
    sqlWeight: 0,
    balanceWeight: 0,
  }));
  const ordered = [...weighted].sort(
    (a, b) => b.balanceWeight - a.balanceWeight || a.index - b.index
  );
  for (const entry of ordered) {
    const bucket = chooseChunk(buckets, entry, maxPerStatement);
    if (bucket !== undefined) {
      bucket.items.push(entry.item);
      bucket.boundValues += entry.values;
      bucket.sqlWeight += entry.sqlWeight;
      bucket.balanceWeight += entry.balanceWeight;
    } else {
      buckets.push({
        items: [entry.item],
        boundValues: entry.values,
        sqlWeight: entry.sqlWeight,
        balanceWeight: entry.balanceWeight,
      });
    }
  }
  return buckets
    .filter((bucket) => bucket.items.length > 0)
    .map((bucket) => bucket.items);
}

function chunkReadWave(
  wave: readonly QueuedRead[],
  lanes: number,
  maxPerStatement: number
): QueuedRead[][] {
  assert.positiveInteger(lanes, 'read wave lanes must be a positive integer');
  assert.positiveInteger(
    maxPerStatement,
    'read wave maxPerStatement must be a positive integer'
  );
  if (wave.length <= lanes) return wave.map((item) => [item]);
  const weighted: WeightedRead[] = wave.map((item, index) => ({
    item,
    index,
    values: item.query.values.length,
    sqlWeight: readSqlWeight(item.query.sql),
    balanceWeight: estimateReadWeight(item.query),
  }));
  const totalSqlWeight = weighted.reduce(
    (sum, entry) => sum + entry.sqlWeight,
    0
  );
  const targetChunks = Math.max(
    lanes,
    Math.ceil(wave.length / maxPerStatement),
    Math.ceil(totalSqlWeight / MAX_COMBINED_SQL_WEIGHT)
  );
  assert.positiveInteger(
    targetChunks,
    'read wave targetChunks must be a positive integer'
  );
  const chunkLimit = Math.min(
    maxPerStatement,
    Math.ceil(wave.length / targetChunks)
  );
  if (!weighted.some((entry) => entry.balanceWeight >= HEAVY_READ_WEIGHT)) {
    return chunkSequentially(weighted, chunkLimit);
  }
  return chunkByWeight(weighted, targetChunks, maxPerStatement);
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
  container: Record<string, unknown>,
  timestampColumns: ReadonlySet<string>
): (() => void)[] | null {
  const settlers: (() => void)[] = [];
  try {
    for (let index = 0; index < chunk.length; index += 1) {
      const item = chunk[index];
      if (item === undefined) continue;
      settlers.push(
        item.parseCell(container[`_r${String(index)}`], timestampColumns)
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
  if (chunk.length === 1) {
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
  db.query(buildCombinedReadSql(chunk)).then(
    (rows) => {
      finish();
      const container = rows[0];
      const settlers =
        container === undefined
          ? null
          : settleCombinedRows(chunk, container, config.timestampColumns);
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
    query: retypeSql<Record<string, unknown>>(query),
    parseCell: (cell, tsCols) => {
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
    for (const chunk of chunks) dispatchChunk(db, chunk, flights, config);
  };

  const settleWave = async (
    gen: number,
    initialCount: number
  ): Promise<void> => {
    let lastSeenCount = initialCount;
    let quietTicks = 0;
    for (let tick = 0; tick < MAX_SETTLE_TICKS; tick += 1) {
      await Promise.resolve();
      if (gen !== generation || !scheduled || pending.length === 0) return;
      if (pending.length > lastSeenCount) {
        lastSeenCount = pending.length;
        quietTicks = 0;
      } else {
        quietTicks += 1;
      }
      if (quietTicks >= QUIET_MICROTASK_TICKS) break;
    }
    if (gen === generation && scheduled && pending.length > 0) flush();
  };

  const enqueue = <T extends Record<string, unknown>>(
    query: Sql<T>
  ): Promise<T[]> => {
    if (!isCoalescableRead(query)) {
      if (UNSAFE_READ_CLAUSES.test(query.sql)) flush();
      return db.query(query);
    }
    return new Promise<T[]>((resolve, reject) => {
      pending.push(createQueuedRead(query, resolve, reject));
      if (!scheduled) {
        scheduled = true;
        void settleWave(generation, pending.length);
      }
    });
  };

  return { flush, enqueue };
}

export function withPostgresReadBatching(
  db: SqlClient,
  options: PostgresReadBatchOptions = {}
): SqlClient {
  if (!isPostgresSqlClient(db)) return db;
  const { flush, enqueue } = createReadQueue(db, {
    lanes: Math.max(1, options.lanes ?? DEFAULT_READ_LANES),
    maxPerStatement: Math.max(
      1,
      options.maxPerStatement ?? DEFAULT_MAX_PER_STATEMENT
    ),
    timestampColumns: options.timestampColumns ?? DEFAULT_TIMESTAMP_COLUMNS,
    fallbackIndividually: options.fallbackIndividually ?? true,
  });
  return propagateRequestMeta(db, {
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
  });
}
