import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { join, raw, retypeSql } from '@pkgs/sql-root-shared-ts/sql';

const DEFAULT_READ_LANES = 5;
const DEFAULT_MAX_PER_STATEMENT = 12;
const MAX_SINGLE_COALESCED_VALUES = 64;
const MAX_COMBINED_VALUES = 2_000;
const QUIET_MICROTASK_TICKS = 8;
const MAX_SETTLE_TICKS = 24;

const READ_HEAD = /^\s*(?:select|with)\b/i;
const UNSAFE_READ_CLAUSES =
  /\b(?:insert|update|delete|merge|for\s+(?:no\s+key\s+)?update|for\s+(?:key\s+)?share|nextval|setval|set_config|pg_(?:try_)?advisory\w*)\b/i;
const PG_TIMESTAMPTZ_JSON_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?[+-]\d{2}:\d{2}$/;

export const DEFAULT_TIMESTAMP_COLUMNS: ReadonlySet<string> = new Set([
  'created_at',
  'updated_at',
  'deleted_at',
]);

export type PostgresReadBatchOptions = {
  readonly lanes?: number | undefined;
  readonly maxPerStatement?: number | undefined;
  readonly timestampColumns?: ReadonlySet<string> | undefined;
};

type QueuedRead = {
  readonly query: Sql<Record<string, unknown>>;
  readonly parseCell: (
    cell: unknown,
    timestampColumns: ReadonlySet<string>
  ) => () => void;
  readonly runDirect: (db: SqlClient, finish: () => void) => void;
};

function isPostgresSqlClient(db: SqlClient): boolean {
  return 'dbScope' in db && db.dbScope !== undefined;
}

export function isCoalescableRead(query: Sql<unknown>): boolean {
  if (query.values.length > MAX_SINGLE_COALESCED_VALUES) return false;
  const text = query.sql;
  if (!READ_HEAD.test(text)) return false;
  if (UNSAFE_READ_CLAUSES.test(text)) return false;
  if (text.includes(';') || text.includes('--') || text.includes('/*')) {
    return false;
  }
  return true;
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

const CTE_HEAD = /^\s*with\b/i;
const WINDOW_CLAUSE = /\bover\s*\(/i;
const UNION_CLAUSE = /\bunion\b/gi;
const JOIN_CLAUSE = /\bjoin\b/gi;

function countMatches(text: string, pattern: RegExp): number {
  let count = 0;
  for (const _ of text.matchAll(pattern)) count += 1;
  return count;
}

export function estimateReadWeight(query: Sql<unknown>): number {
  const text = query.sql;
  let weight = 1;
  if (WINDOW_CLAUSE.test(text)) weight += 8;
  if (CTE_HEAD.test(text)) weight += 5;
  weight += Math.min(12, countMatches(text, UNION_CLAUSE) * 3);
  weight += Math.min(8, countMatches(text, JOIN_CLAUSE) * 2);
  if (text.length > 600) weight += 3;
  weight += Math.min(4, Math.floor(query.values.length / 8));
  return weight;
}

type ReadBucket = {
  readonly items: QueuedRead[];
  weight: number;
  boundValues: number;
};

function selectBucket(
  buckets: readonly ReadBucket[],
  itemValues: number,
  maxPerStatement: number
): ReadBucket | undefined {
  let best: ReadBucket | undefined;
  for (const bucket of buckets) {
    if (bucket.items.length >= maxPerStatement) continue;
    if (
      bucket.items.length > 0 &&
      bucket.boundValues + itemValues > MAX_COMBINED_VALUES
    ) {
      continue;
    }
    if (
      best === undefined ||
      bucket.weight < best.weight ||
      (bucket.weight === best.weight && bucket.items.length < best.items.length)
    ) {
      best = bucket;
    }
  }
  return best;
}

function chunkSequentially(
  wave: readonly QueuedRead[],
  targetChunks: number,
  maxPerStatement: number
): QueuedRead[][] {
  const chunkLimit = Math.min(
    maxPerStatement,
    Math.ceil(wave.length / targetChunks)
  );
  const chunks: QueuedRead[][] = [];
  let current: QueuedRead[] = [];
  let boundValues = 0;
  for (const item of wave) {
    const itemValues = item.query.values.length;
    if (
      current.length > 0 &&
      (current.length >= chunkLimit ||
        boundValues + itemValues > MAX_COMBINED_VALUES)
    ) {
      chunks.push(current);
      current = [];
      boundValues = 0;
    }
    current.push(item);
    boundValues += itemValues;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function chunkReadWave(
  wave: readonly QueuedRead[],
  lanes: number,
  maxPerStatement: number
): QueuedRead[][] {
  if (wave.length <= lanes) return wave.map((item) => [item]);
  const targetChunks = Math.max(
    lanes,
    Math.ceil(wave.length / maxPerStatement)
  );
  const weighted = wave.map((item, index) => ({
    item,
    index,
    weight: estimateReadWeight(item.query),
    values: item.query.values.length,
  }));
  const firstWeight = weighted[0]?.weight ?? 1;
  if (weighted.every((entry) => entry.weight === firstWeight)) {
    return chunkSequentially(wave, targetChunks, maxPerStatement);
  }
  const buckets: ReadBucket[] = Array.from({ length: targetChunks }, () => ({
    items: [],
    weight: 0,
    boundValues: 0,
  }));
  weighted.sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const entry of weighted) {
    let bucket = selectBucket(buckets, entry.values, maxPerStatement);
    if (bucket === undefined) {
      bucket = { items: [], weight: 0, boundValues: 0 };
      buckets.push(bucket);
    }
    bucket.items.push(entry.item);
    bucket.weight += entry.weight;
    bucket.boundValues += entry.values;
  }
  return buckets
    .filter((bucket) => bucket.items.length > 0)
    .map((bucket) => bucket.items);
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

function dispatchChunk(
  db: SqlClient,
  chunk: readonly QueuedRead[],
  timestampColumns: ReadonlySet<string>,
  flights: FlightTracker
): void {
  if (chunk.length === 1) {
    runIndividually(db, chunk, flights);
    return;
  }
  const combined = buildCombinedReadSql(chunk);
  const finish = flights.begin();
  db.query(combined).then(
    (rows) => {
      finish();
      const container = rows[0];
      const settlers =
        container === undefined
          ? null
          : settleCombinedRows(chunk, container, timestampColumns);
      if (settlers === null) {
        runIndividually(db, chunk, flights);
        return;
      }
      for (const settle of settlers) settle();
    },
    () => {
      finish();
      runIndividually(db, chunk, flights);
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

function createReadQueue(
  db: SqlClient,
  lanes: number,
  maxPerStatement: number,
  timestampColumns: ReadonlySet<string>
) {
  const pending: QueuedRead[] = [];
  const flights = createFlightTracker();
  let scheduled = false;
  let generation = 0;

  const flush = (): void => {
    generation += 1;
    scheduled = false;
    if (pending.length === 0) return;
    const wave = pending.splice(0);
    const availableLanes = Math.max(1, lanes - flights.count());
    for (const chunk of chunkReadWave(wave, availableLanes, maxPerStatement)) {
      dispatchChunk(db, chunk, timestampColumns, flights);
    }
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
    if (!isCoalescableRead(query)) return db.query(query);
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
  const lanes = Math.max(1, options.lanes ?? DEFAULT_READ_LANES);
  const maxPerStatement = Math.max(
    1,
    options.maxPerStatement ?? DEFAULT_MAX_PER_STATEMENT
  );
  const timestampColumns =
    options.timestampColumns ?? DEFAULT_TIMESTAMP_COLUMNS;
  const { flush, enqueue } = createReadQueue(
    db,
    lanes,
    maxPerStatement,
    timestampColumns
  );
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
