import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { join, raw, retypeSql } from '@pkgs/sql-root-shared-ts/sql';

const DEFAULT_READ_LANES = 5;
const DEFAULT_MAX_PER_STATEMENT = 8;
const MAX_COMBINED_VALUES = 2_000;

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
  readonly runDirect: (db: SqlClient) => void;
};

function isPostgresSqlClient(db: SqlClient): boolean {
  return 'dbScope' in db && db.dbScope !== undefined;
}

export function isCoalescableRead(query: Sql<unknown>): boolean {
  if (query.values.length > MAX_COMBINED_VALUES) return false;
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

function runIndividually(db: SqlClient, chunk: readonly QueuedRead[]): void {
  for (const item of chunk) item.runDirect(db);
}

function dispatchChunk(
  db: SqlClient,
  chunk: readonly QueuedRead[],
  timestampColumns: ReadonlySet<string>
): void {
  if (chunk.length === 1) {
    runIndividually(db, chunk);
    return;
  }
  const combined = buildCombinedReadSql(chunk);
  db.query(combined).then(
    (rows) => {
      const container = rows[0];
      if (container === undefined) {
        runIndividually(db, chunk);
        return;
      }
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
        runIndividually(db, chunk);
        return;
      }
      for (const settle of settlers) settle();
    },
    () => {
      runIndividually(db, chunk);
    }
  );
}

function createReadQueue(
  db: SqlClient,
  lanes: number,
  maxPerStatement: number,
  timestampColumns: ReadonlySet<string>
) {
  const pending: QueuedRead[] = [];
  let scheduled = false;

  const flush = (): void => {
    scheduled = false;
    if (pending.length === 0) return;
    const wave = pending.splice(0);
    for (const chunk of chunkReadWave(wave, lanes, maxPerStatement)) {
      dispatchChunk(db, chunk, timestampColumns);
    }
  };

  const enqueue = <T extends Record<string, unknown>>(
    query: Sql<T>
  ): Promise<T[]> => {
    if (!isCoalescableRead(query)) return db.query(query);
    return new Promise<T[]>((resolve, reject) => {
      pending.push({
        query: retypeSql<Record<string, unknown>>(query),
        parseCell: (cell, tsCols) => {
          const rows = parseRowsCell<T>(cell, tsCols);
          return () => resolve(rows);
        },
        runDirect: (inner) => {
          inner.query(query).then(resolve, reject);
        },
      });
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(flush);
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
