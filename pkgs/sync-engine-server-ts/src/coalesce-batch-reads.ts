import {
  type SqlClient,
  supportsCoalescedJsonReads,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { ident, join, retypeSql } from '@pkgs/sql-root-shared-ts/sql';
import {
  parseSqlAst,
  selectSourceTables,
} from '@pkgs/sync-engine-shared-ts/classify';

export type BatchReadSchema = Readonly<
  Record<string, Readonly<Record<string, string>>>
>;

export type CoalesceBatchReadsOptions = {
  readonly schema: BatchReadSchema;
  readonly targetLanes?: number;
  readonly maxPerQuery?: number;
  readonly maxParamsPerQuery?: number;
};

type Row = Record<string, unknown>;

export type BatchReadDb = Pick<SqlClient, 'run' | 'transaction'> & {
  readonly dbScope?: { readonly schema: string };
  readonly query: (statement: Sql<Row>) => Promise<Row[]>;
};

const BATCH_COLUMN_ALIASES = [
  ident('_b0'),
  ident('_b1'),
  ident('_b2'),
  ident('_b3'),
  ident('_b4'),
  ident('_b5'),
  ident('_b6'),
  ident('_b7'),
] as const;

const BATCH_COLUMN_NAMES = [
  '_b0',
  '_b1',
  '_b2',
  '_b3',
  '_b4',
  '_b5',
  '_b6',
  '_b7',
] as const;

const DEFAULT_TARGET_LANES = 5;
const DEFAULT_MAX_PER_QUERY = BATCH_COLUMN_ALIASES.length;
const DEFAULT_MAX_PARAMS_PER_QUERY = 500;
const MAX_VALUES_PER_STATEMENT = 200;
const ANALYSIS_CACHE_MAX = 256;
const MAX_EXPR_WALK_STEPS = 4_096;

const READ_HEAD = /^\s*(?:select|with)\b/i;
const LOCKS_OR_WRITES =
  /\b(?:insert|update|delete|merge|for\s+(?:key\s+)?share|for\s+update|nextval|setval|set_config|pg_(?:try_)?advisory\w*)\b/i;

const UNSUPPORTED_TYPES = new Set<string>(['blob', 'numeric', 'date']);

type TableColumnsMeta = {
  readonly timestamps: ReadonlySet<string>;
  readonly nonTimestamps: ReadonlySet<string>;
  readonly hasUnsupported: boolean;
};

type StatementAnalysis = {
  readonly timestampCols: readonly string[];
};

type CompiledSchema = {
  readonly tables: ReadonlyMap<string, TableColumnsMeta>;
  readonly analysisCache: Map<string, StatementAnalysis | null>;
};

const compiledSchemas = new WeakMap<BatchReadSchema, CompiledSchema>();

function isRecord(value: unknown): value is Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asNode(value: unknown): Row | undefined {
  return isRecord(value) ? value : undefined;
}

function compileTableMeta(
  columns: Readonly<Record<string, string>>
): TableColumnsMeta {
  const timestamps = new Set<string>();
  const nonTimestamps = new Set<string>();
  let hasUnsupported = false;
  for (const [colName, colType] of Object.entries(columns)) {
    if (UNSUPPORTED_TYPES.has(colType)) hasUnsupported = true;
    else if (colType === 'timestamp') timestamps.add(colName);
    else nonTimestamps.add(colName);
  }
  return { timestamps, nonTimestamps, hasUnsupported };
}

function compileSchema(schema: BatchReadSchema): CompiledSchema {
  const cached = compiledSchemas.get(schema);
  if (cached !== undefined) return cached;
  const tables = new Map<string, TableColumnsMeta>();
  for (const [tableName, columns] of Object.entries(schema)) {
    tables.set(tableName, compileTableMeta(columns));
  }
  const compiled: CompiledSchema = { tables, analysisCache: new Map() };
  compiledSchemas.set(schema, compiled);
  return compiled;
}

function isPlainReadSql(sqlText: string): boolean {
  return (
    !sqlText.includes(';') &&
    READ_HEAD.test(sqlText) &&
    !LOCKS_OR_WRITES.test(sqlText)
  );
}

function extractIdentValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  const node = asNode(value);
  if (node === undefined) return undefined;
  const direct = node['value'];
  if (typeof direct === 'string') return direct;
  const nested = asNode(node['expr'])?.['value'];
  return typeof nested === 'string' ? nested : undefined;
}

function isTimestampColumnRef(
  node: Row,
  timestamps: ReadonlySet<string>
): boolean {
  if (node['type'] !== 'column_ref') return false;
  const colName = extractIdentValue(node['column']);
  return colName !== undefined && timestamps.has(colName);
}

function expandExprStep(
  current: unknown,
  timestamps: ReadonlySet<string>,
  pending: unknown[]
): boolean {
  if (Array.isArray(current)) {
    for (const item of current) pending.push(item);
    return false;
  }
  const node = asNode(current);
  if (node === undefined) return false;
  if (isTimestampColumnRef(node, timestamps)) return true;
  for (const value of Object.values(node)) pending.push(value);
  return false;
}

function exprReferencesTimestamp(
  root: unknown,
  timestamps: ReadonlySet<string>
): boolean {
  if (timestamps.size === 0) return false;
  const pending: unknown[] = [root];
  for (let step = 0; step < MAX_EXPR_WALK_STEPS; step += 1) {
    const current = pending.pop();
    if (current === undefined) return false;
    if (expandExprStep(current, timestamps, pending)) return true;
  }
  return true;
}

function mergeTableMeta(
  compiled: CompiledSchema,
  tableNames: readonly string[]
): { readonly timestamps: Set<string> } | null {
  const timestamps = new Set<string>();
  const nonTimestamps = new Set<string>();
  for (const name of tableNames) {
    const meta = compiled.tables.get(name);
    if (meta === undefined || meta.hasUnsupported) return null;
    for (const col of meta.timestamps) timestamps.add(col);
    for (const col of meta.nonTimestamps) nonTimestamps.add(col);
  }
  for (const col of timestamps) {
    if (nonTimestamps.has(col)) return null;
  }
  return { timestamps };
}

function isQualifiedStar(expr: Row): boolean {
  if (expr['column'] !== '*') return false;
  const table = extractIdentValue(expr['table']);
  return table !== undefined && table.length > 0;
}

function columnOutputName(
  colNode: Row,
  expr: Row
): { readonly name: string; readonly aliased: boolean } | null {
  const alias = extractIdentValue(colNode['as']);
  if (alias !== undefined && alias.length > 0) {
    return { name: alias, aliased: true };
  }
  if (expr['type'] !== 'column_ref') return null;
  const colName = extractIdentValue(expr['column']);
  return colName !== undefined && colName.length > 0
    ? { name: colName, aliased: false }
    : null;
}

function validateColumnEntry(
  col: unknown,
  multiTable: boolean,
  timestamps: ReadonlySet<string>,
  seenNames: Set<string>
): boolean {
  if (col === '*') return !multiTable;
  const colNode = asNode(col);
  const expr = asNode(colNode?.['expr']);
  if (colNode === undefined || expr === undefined) return false;
  if (expr['column'] === '*') return !multiTable || isQualifiedStar(expr);
  const output = columnOutputName(colNode, expr);
  if (output === null || seenNames.has(output.name)) return false;
  seenNames.add(output.name);
  return !(
    output.aliased &&
    !timestamps.has(output.name) &&
    exprReferencesTimestamp(expr, timestamps)
  );
}

function validateSelectColumns(
  ast: Row,
  timestamps: ReadonlySet<string>
): boolean {
  const from = ast['from'];
  const multiTable = Array.isArray(from) && from.length > 1;
  const columns = ast['columns'];
  if (columns === '*') return !multiTable;
  if (!Array.isArray(columns) || columns.length === 0) return false;
  const seenNames = new Set<string>();
  for (const col of columns) {
    if (!validateColumnEntry(col, multiTable, timestamps, seenNames)) {
      return false;
    }
  }
  return true;
}

function cacheAnalysis(
  cache: Map<string, StatementAnalysis | null>,
  key: string,
  value: StatementAnalysis | null
): StatementAnalysis | null {
  if (cache.has(key)) cache.delete(key);
  else if (cache.size >= ANALYSIS_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
  return value;
}

function computeStatementAnalysis(
  compiled: CompiledSchema,
  statement: Sql<unknown>
): StatementAnalysis | null {
  if (!isPlainReadSql(statement.sql)) return null;
  const ast = parseSqlAst(statement);
  if (ast === undefined || String(ast['type']).toLowerCase() !== 'select') {
    return null;
  }
  const tableNames = selectSourceTables(statement);
  if (tableNames === null || tableNames.length === 0) return null;
  const merged = mergeTableMeta(compiled, tableNames);
  if (merged === null) return null;
  if (!validateSelectColumns(ast, merged.timestamps)) return null;
  return { timestampCols: [...merged.timestamps] };
}

function analyzeStatement(
  compiled: CompiledSchema,
  statement: Sql<unknown>
): StatementAnalysis | null {
  if (statement.values.length > MAX_VALUES_PER_STATEMENT) return null;
  const key = statement.text;
  const cached = compiled.analysisCache.get(key);
  if (cached !== undefined) {
    return cacheAnalysis(compiled.analysisCache, key, cached);
  }
  return cacheAnalysis(
    compiled.analysisCache,
    key,
    computeStatementAnalysis(compiled, statement)
  );
}

type PendingRead = {
  readonly statement: Sql<Row>;
  readonly timestampCols: readonly string[];
  readonly resolve: (rows: Row[]) => void;
  readonly reject: (error: unknown) => void;
};

function takeChunk(
  entries: readonly PendingRead[],
  start: number,
  targetSize: number,
  maxParamsPerQuery: number
): PendingRead[] {
  const current: PendingRead[] = [];
  let params = 0;
  for (
    let count = 0;
    count < targetSize && start + count < entries.length;
    count += 1
  ) {
    const entry = entries[start + count];
    if (entry === undefined) break;
    const entryParams = entry.statement.values.length;
    if (current.length > 0 && params + entryParams > maxParamsPerQuery) break;
    current.push(entry);
    params += entryParams;
  }
  return current;
}

function chunkEntries(
  entries: readonly PendingRead[],
  targetLanes: number,
  maxPerQuery: number,
  maxParamsPerQuery: number
): PendingRead[][] {
  if (entries.length <= targetLanes) {
    return entries.map((entry) => [entry]);
  }
  const cappedMax = Math.min(maxPerQuery, BATCH_COLUMN_ALIASES.length);
  const totalSlots = Math.max(
    targetLanes,
    Math.ceil(entries.length / cappedMax)
  );
  const chunks: PendingRead[][] = [];
  let cursor = 0;
  for (let slot = 0; slot < totalSlots && cursor < entries.length; slot += 1) {
    const targetSize = Math.min(
      cappedMax,
      Math.ceil((entries.length - cursor) / (totalSlots - slot))
    );
    const current = takeChunk(entries, cursor, targetSize, maxParamsPerQuery);
    if (current.length === 0) break;
    chunks.push(current);
    cursor += current.length;
  }
  for (let i = cursor; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry !== undefined) chunks.push([entry]);
  }
  return chunks;
}

function restoreTimestampColumns(
  rows: readonly Row[],
  timestampCols: readonly string[]
): Row[] {
  if (timestampCols.length === 0 || rows.length === 0) {
    return rows.map((row) => ({ ...row }));
  }
  return rows.map((row) => {
    const restored: Row = { ...row };
    for (const col of timestampCols) {
      const value = restored[col];
      if (typeof value !== 'string') continue;
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) restored[col] = parsed;
    }
    return restored;
  });
}

function unpackColumnRows(
  raw: unknown,
  timestampCols: readonly string[]
): Row[] {
  if (raw === null || raw === undefined) return [];
  const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!Array.isArray(parsed)) {
    throw new Error('coalesced batch read expected array payload');
  }
  const rows: Row[] = [];
  for (const item of parsed) {
    if (!isRecord(item)) {
      throw new Error('coalesced batch read expected object row');
    }
    rows.push(item);
  }
  return restoreTimestampColumns(rows, timestampCols);
}

async function runSingleEntry(
  db: SqlClient,
  entry: PendingRead
): Promise<void> {
  try {
    entry.resolve(await db.query(entry.statement));
  } catch (error: unknown) {
    entry.reject(error);
  }
}

async function runIndividually(
  db: SqlClient,
  chunk: readonly PendingRead[]
): Promise<void> {
  await Promise.all(chunk.map((entry) => runSingleEntry(db, entry)));
}

function buildCombinedQuery(chunk: readonly PendingRead[]): Sql<Row> | null {
  const columns = [];
  for (const [index, entry] of chunk.entries()) {
    const alias = BATCH_COLUMN_ALIASES[index];
    if (alias === undefined) return null;
    columns.push(
      sql`(SELECT json_agg(_r) FROM (${entry.statement}) AS _r) AS ${alias}`
    );
  }
  return sql<Row>`SELECT ${join(columns, ', ')}`;
}

async function runCombinedChunk(
  db: SqlClient,
  chunk: readonly PendingRead[]
): Promise<void> {
  if (chunk.length === 1 && chunk[0] !== undefined) {
    await runSingleEntry(db, chunk[0]);
    return;
  }
  const combined = buildCombinedQuery(chunk);
  if (combined === null) {
    await runIndividually(db, chunk);
    return;
  }
  try {
    const rows = await db.query(combined);
    const resultRow = rows[0];
    if (resultRow === undefined) {
      throw new Error('coalesced batch read returned no row');
    }
    const unpacked = chunk.map((entry, index) => {
      const colName = BATCH_COLUMN_NAMES[index];
      if (colName === undefined) {
        throw new Error('coalesced batch column index out of bounds');
      }
      return unpackColumnRows(resultRow[colName], entry.timestampCols);
    });
    for (const [index, entry] of chunk.entries()) {
      entry.resolve(unpacked[index] ?? []);
    }
  } catch {
    await runIndividually(db, chunk);
  }
}

export function withCoalescedBatchReads(
  db: SqlClient,
  options: CoalesceBatchReadsOptions
): BatchReadDb {
  if (!supportsCoalescedJsonReads(db)) return db;
  const compiled = compileSchema(options.schema);
  const targetLanes = options.targetLanes ?? DEFAULT_TARGET_LANES;
  const maxPerQuery = Math.min(
    options.maxPerQuery ?? DEFAULT_MAX_PER_QUERY,
    BATCH_COLUMN_ALIASES.length
  );
  const maxParamsPerQuery =
    options.maxParamsPerQuery ?? DEFAULT_MAX_PARAMS_PER_QUERY;
  const pending: PendingRead[] = [];
  let flushScheduled = false;

  const flush = (): void => {
    flushScheduled = false;
    const wave = pending.splice(0, pending.length);
    if (wave.length === 0) return;
    const chunks = chunkEntries(
      wave,
      targetLanes,
      maxPerQuery,
      maxParamsPerQuery
    );
    for (const chunk of chunks) {
      void runCombinedChunk(db, chunk);
    }
  };

  const query = (statement: Sql<Row>): Promise<Row[]> => {
    const analysis = analyzeStatement(compiled, statement);
    if (analysis === null) return db.query(statement);
    return new Promise<Row[]>((resolve, reject) => {
      pending.push({
        statement: retypeSql<Row>(statement),
        timestampCols: analysis.timestampCols,
        resolve,
        reject,
      });
      if (!flushScheduled) {
        flushScheduled = true;
        queueMicrotask(() => queueMicrotask(flush));
      }
    });
  };

  return propagateRequestMeta<BatchReadDb>(db, {
    query,
    run: (statement) => db.run(statement),
    transaction: (fn, mode) => db.transaction(fn, mode),
  });
}
