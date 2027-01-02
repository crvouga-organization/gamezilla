import type { Sql } from '@platform/sql-shared/sql';

const MAX_SINGLE_COALESCED_VALUES = 64;

const WRITE_HEAD =
  /^\s*(?:insert\s+into|update(?:\s+only)?|delete\s+from(?:\s+only)?)\s+(?:"?([a-z_][a-z0-9_]*)"?\.)?"?([a-z_][a-z0-9_]*)"?\b/i;
const INSERT_HEAD = /^\s*insert\s+into\b/i;
const TABLE_REF_RE =
  /\b(?:from|join|into|update)\s+(?:only\s+)?(?:"?([a-z_][a-z0-9_]*)"?\.)?"?([a-z_][a-z0-9_]*)"?\b/gi;
const READ_TABLE_REF_RE =
  /\b(?:from|join)\s+(?:only\s+)?(?:"?([a-z_][a-z0-9_]*)"?\.)?"?([a-z_][a-z0-9_]*)"?\b/gi;
const COMMA_JOIN_RE =
  /\bfrom\s+(?:only\s+)?(?:"?[a-z_][a-z0-9_]*"?\.)?"?[a-z_][a-z0-9_]*"?(?:\s+(?:as\s+)?[a-z_][a-z0-9_]*)?\s*,/i;
const UNSAFE_WRITE_CLAUSES =
  /\b(?:for\s+(?:no\s+key\s+)?update|for\s+(?:key\s+)?share|nextval|setval|set_config|pg_(?:try_)?advisory\w*)\b/i;
const ON_CONFLICT_DO_NOTHING_RE =
  /\bon\s+conflict(?:\s*\([^)]*\)|\s+on\s+constraint\s+"?[a-z_][a-z0-9_]*"?)?\s+do\s+nothing\b/i;
const DO_UPDATE_RE = /\bdo\s+update\b/i;
const STAR_RETURNING_RE = /\breturning\s+\*\s*$/i;
const SIMPLE_STAR_SELECT_RE =
  /^\s*select\s+\*\s+from\s+(?:"?[a-z_][a-z0-9_]*"?\.)?"?([a-z_][a-z0-9_]*)"?(?:\s+(?:as\s+)?[a-z_][a-z0-9_]*)?(?:\s+where\b|\s+order\b|\s+limit\b|\s*$)/i;
const MULTI_TABLE_SELECT_RE = /\b(?:join|union|intersect|except)\b/i;
const PG_TIMESTAMPTZ_JSON_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?[+-]\d{2}:\d{2}$/;

const SKIPPED_TABLE_KEYWORDS: ReadonlySet<string> = new Set([
  'only',
  'lateral',
  'select',
  'values',
  'set',
  'default',
  'nothing',
]);

export type ParsedWrite = {
  readonly writeTable: string;
  readonly readTables: ReadonlySet<string>;
  readonly allTables: ReadonlySet<string>;
  readonly hasReturning: boolean;
  readonly appendOnlyInsert: boolean;
};

export type WriteConflictTarget = {
  readonly writeTable: string;
  readonly readTables: ReadonlySet<string>;
  readonly appendOnlyInsert: boolean;
};

export type WriteConflictState = {
  readonly writeTables: ReadonlySet<string>;
  readonly nonAppendWriteTables: ReadonlySet<string>;
  readonly writeReadTables: ReadonlySet<string>;
};

function stripSingleQuotedLiterals(text: string): string {
  return text.replace(/'(?:''|[^'])*'/g, "''");
}

function hasDisallowedWriteSyntax(query: Sql<unknown>): boolean {
  const text = query.sql;
  return (
    query.values.length > MAX_SINGLE_COALESCED_VALUES ||
    text.includes(';') ||
    text.includes('--') ||
    text.includes('/*')
  );
}

function collectTablesMatching(stripped: string, pattern: RegExp): Set<string> {
  const tables = new Set<string>();
  for (const match of stripped.matchAll(pattern)) {
    const table = match[2]?.toLowerCase();
    if (table !== undefined && !SKIPPED_TABLE_KEYWORDS.has(table)) {
      tables.add(table);
    }
  }
  return tables;
}

function isAppendOnlyInsert(
  stripped: string,
  target: string,
  readTables: ReadonlySet<string>
): boolean {
  return (
    INSERT_HEAD.test(stripped) &&
    ON_CONFLICT_DO_NOTHING_RE.test(stripped) &&
    !DO_UPDATE_RE.test(stripped) &&
    !readTables.has(target)
  );
}

export function isStarReturning(querySql: string): boolean {
  return STAR_RETURNING_RE.test(querySql.trim());
}

export function detectStarSelectTable(querySql: string): string | null {
  const stripped = stripSingleQuotedLiterals(querySql);
  if (MULTI_TABLE_SELECT_RE.test(stripped) || COMMA_JOIN_RE.test(stripped)) {
    return null;
  }
  const match = SIMPLE_STAR_SELECT_RE.exec(stripped);
  const table = match?.[1]?.toLowerCase();
  if (table === undefined || SKIPPED_TABLE_KEYWORDS.has(table)) return null;
  return table;
}

export function parseCoalescableWrite(
  query: Sql<unknown>,
  mode: 'query' | 'run'
): ParsedWrite | null {
  if (hasDisallowedWriteSyntax(query)) return null;
  const stripped = stripSingleQuotedLiterals(query.sql);
  if (UNSAFE_WRITE_CLAUSES.test(stripped) || COMMA_JOIN_RE.test(stripped)) {
    return null;
  }
  const rawTarget = WRITE_HEAD.exec(stripped)?.[2]?.toLowerCase();
  if (rawTarget === undefined || SKIPPED_TABLE_KEYWORDS.has(rawTarget)) {
    return null;
  }
  const hasReturning = /\breturning\b/i.test(stripped);
  if (mode === 'query' && !hasReturning) return null;
  const readTables = collectTablesMatching(stripped, READ_TABLE_REF_RE);
  const allTables = collectTablesMatching(stripped, TABLE_REF_RE);
  allTables.add(rawTarget);
  return {
    writeTable: rawTarget,
    readTables,
    allTables,
    hasReturning,
    appendOnlyInsert: isAppendOnlyInsert(stripped, rawTarget, readTables),
  };
}

export function collectReadTables(
  querySql: string
): ReadonlySet<string> | null {
  const stripped = stripSingleQuotedLiterals(querySql);
  if (COMMA_JOIN_RE.test(stripped)) return null;
  return collectTablesMatching(stripped, TABLE_REF_RE);
}

export function isCoalescableWrite(
  query: Sql<unknown>,
  mode: 'query' | 'run'
): boolean {
  return parseCoalescableWrite(query, mode) !== null;
}

export function writeConflictsWithState(
  item: WriteConflictTarget,
  state: WriteConflictState
): boolean {
  if (state.writeReadTables.has(item.writeTable)) return true;
  for (const table of item.readTables) {
    if (state.writeTables.has(table)) return true;
  }
  if (!state.writeTables.has(item.writeTable)) return false;
  return (
    !item.appendOnlyInsert || state.nonAppendWriteTables.has(item.writeTable)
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
  timestampColumns: ReadonlySet<string>,
  fillNullColumns?: readonly string[]
): T {
  if (!isRowRecord<T>(row)) {
    throw new Error('coalesced write returned a non-object row');
  }
  let overrides: Record<string, unknown> | null = null;
  if (fillNullColumns !== undefined) {
    for (const column of fillNullColumns) {
      if (!(column in row)) {
        overrides ??= {};
        overrides[column] = null;
      }
    }
  }
  for (const [key, value] of Object.entries(row)) {
    if (
      typeof value === 'string' &&
      isTimestampColumn(key, timestampColumns) &&
      PG_TIMESTAMPTZ_JSON_RE.test(value)
    ) {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) {
        overrides ??= {};
        overrides[key] = parsed.toISOString();
      }
    }
  }
  return overrides === null ? row : ({ ...row, ...overrides } as T);
}

type ColumnarCell = {
  readonly k: readonly string[];
  readonly r: readonly (readonly unknown[])[];
};

function isColumnarCell(value: unknown): value is ColumnarCell {
  return (
    isRowRecord(value) && Array.isArray(value['k']) && Array.isArray(value['r'])
  );
}

function hydrateColumnarCell<T extends Record<string, unknown>>(
  cell: ColumnarCell,
  timestampColumns: ReadonlySet<string>
): T[] {
  const { k: keys, r: rows } = cell;
  return rows.map((values) => {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (key === undefined) continue;
      let value = values[i] ?? null;
      if (
        typeof value === 'string' &&
        isTimestampColumn(key, timestampColumns) &&
        PG_TIMESTAMPTZ_JSON_RE.test(value)
      ) {
        const parsed = new Date(value);
        if (!Number.isNaN(parsed.getTime())) value = parsed.toISOString();
      }
      out[key] = value;
    }
    return out as T;
  });
}

export function parseRowsCell<T extends Record<string, unknown>>(
  cell: unknown,
  timestampColumns: ReadonlySet<string>,
  fillNullColumns?: readonly string[]
): T[] {
  if (cell === null || cell === undefined) return [];
  const parsed: unknown = typeof cell === 'string' ? JSON.parse(cell) : cell;
  if (isColumnarCell(parsed)) {
    return hydrateColumnarCell<T>(parsed, timestampColumns);
  }
  if (!Array.isArray(parsed)) {
    throw new Error('coalesced write cell is not an array');
  }
  return parsed.map((row) =>
    hydrateRow<T>(row, timestampColumns, fillNullColumns)
  );
}

export function readLastInsertRowid(
  rows: readonly Record<string, unknown>[]
): number {
  const id = rows[0]?.['id'];
  if (typeof id === 'string' && !/^-?\d+$/.test(id)) return 0;
  if (
    typeof id === 'number' ||
    typeof id === 'string' ||
    typeof id === 'bigint'
  ) {
    const n = Number(id);
    return Number.isSafeInteger(n) ? n : 0;
  }
  return 0;
}
