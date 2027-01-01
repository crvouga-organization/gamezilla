import { assert } from '@platform/assert-shared/singleton';
import type { Sql } from '@platform/sql-shared/sql';
import { Parser } from 'node-sql-parser/build/postgresql';

export type SqlAstDialect = 'postgresql' | 'sqlite';

type ClassifiedWrite = {
  readonly kind: 'write';
  readonly table: string;
  readonly op: 'insert' | 'upsert' | 'update';
  readonly softDelete: boolean;
};

type ClassifiedRead = {
  readonly kind: 'read';
  readonly tables: readonly string[];
  readonly selectsStar: boolean;
  readonly hasDeletedAtColumn: boolean;
  readonly hasDeletedAtPredicate: boolean;
  readonly hasLimit: boolean;
  readonly hasOrderBy: boolean;
};

export type ClassifiedStatement =
  | ClassifiedWrite
  | ClassifiedRead
  | { readonly kind: 'delete'; readonly table: string }
  | { readonly kind: 'other'; readonly reason: string };

export type SqlTextSource = Pick<Sql<unknown>, 'text'>;

function createSqlParserGetter(): () => Parser {
  let parser: Parser | undefined;
  return () => {
    parser ??= new Parser();
    return parser;
  };
}

const sqlParser = createSqlParserGetter();

type AstNode = Record<string, unknown>;

const RESERVED_IDENT_RE = /\b(at)\b/gi;

function quoteReservedIdents(sqlText: string): string {
  return sqlText.replace(RESERVED_IDENT_RE, (match, _word, offset: number) => {
    const prev = offset > 0 ? sqlText[offset - 1] : '';
    if (prev === '"' || prev === "'" || prev === '`') return match;
    return `"${match}"`;
  });
}

export function sqlTextForAst(query: SqlTextSource): string {
  return quoteReservedIdents(query.text);
}

function asArray<T>(v: T | T[]): T[] {
  return Array.isArray(v) ? v : [v];
}

function isAstNode(v: unknown): v is AstNode {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asNode(v: unknown): AstNode | undefined {
  return isAstNode(v) ? v : undefined;
}

type TableWalkStep =
  | { readonly done: true; readonly table: string | undefined }
  | { readonly done: false; readonly next: unknown };

function stepTableName(node: unknown): TableWalkStep {
  if (node === null || node === undefined) {
    return { done: true, table: undefined };
  }
  if (typeof node === 'string') return { done: true, table: node };
  if (Array.isArray(node)) return { done: false, next: node[0] };
  const table = asNode(node)?.['table'];
  if (typeof table === 'string') return { done: true, table };
  if (Array.isArray(table)) return { done: false, next: table };
  return { done: true, table: undefined };
}

function tableNameFromNode(node: unknown): string | undefined {
  let step = stepTableName(node);
  for (let depth = 1; depth <= MAX_AST_TABLE_WALK_DEPTH; depth++) {
    if (step.done) return step.table;
    step = stepTableName(step.next);
  }
  assert.ok(step.done, 'AST table walk depth');
  return step.table;
}

function collectFromTables(from: unknown, out: Set<string>): void {
  if (!Array.isArray(from)) return;
  for (const item of from) {
    const name = tableNameFromNode(item);
    if (name !== undefined) out.add(name);
  }
}

function columnNames(columns: unknown): string[] {
  if (columns === '*') return ['*'];
  if (!Array.isArray(columns)) return [];
  const names: string[] = [];
  for (const col of columns) {
    if (col === '*') {
      names.push('*');
      continue;
    }
    const c = asNode(col);
    if (c === undefined) continue;
    const expr = asNode(c['expr']);
    if (expr === undefined) continue;
    if (expr['type'] === 'column_ref' && typeof expr['column'] === 'string') {
      names.push(expr['column']);
    } else if (expr['column'] === '*') {
      names.push('*');
    }
  }
  return names;
}

function hasDeletedAtInWhere(where: unknown): boolean {
  if (where === null || where === undefined) return false;
  const json = JSON.stringify(where);
  return json.includes('"deleted_at"');
}

function stringField(
  node: AstNode | undefined,
  key: string
): string | undefined {
  const value = node?.[key];
  return typeof value === 'string' ? value : undefined;
}

function nestedColumnValue(column: unknown): string | undefined {
  const nested = asNode(column);
  return (
    stringField(asNode(nested?.['expr']), 'value') ??
    stringField(nested, 'value')
  );
}

function columnRefName(col: unknown): string | undefined {
  if (typeof col === 'string') return col;
  const o = asNode(col);
  if (o === undefined) return undefined;
  return (
    stringField(o, 'column') ??
    nestedColumnValue(o['column']) ??
    stringField(asNode(o['expr']), 'value') ??
    stringField(o, 'value')
  );
}

function setAssignsDeletedAt(set: unknown): boolean {
  if (!Array.isArray(set)) return false;
  for (const item of set) {
    const node = asNode(item);
    if (node === undefined) continue;
    if (columnRefName(node['column']) === 'deleted_at') return true;
  }
  return false;
}

function selectHasLimit(limit: unknown): boolean {
  if (limit === null || limit === undefined) return false;
  const node = asNode(limit);
  if (node === undefined) return true;
  const value = node['value'];
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function orderClausePresent(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return isAstNode(value);
}

function lastUnionArm(ast: AstNode): AstNode {
  let current = ast;
  for (let depth = 0; depth < MAX_AST_TABLE_WALK_DEPTH; depth++) {
    const next = asNode(current['_next']);
    if (next === undefined) return current;
    current = next;
  }
  return current;
}

function selectHasOrderBy(ast: AstNode): boolean {
  return orderClausePresent(lastUnionArm(ast)['orderby']);
}

function classifyDelete(ast: AstNode): ClassifiedStatement {
  const table =
    tableNameFromNode(ast['from']) ?? tableNameFromNode(ast['table']);
  if (table === undefined) {
    return { kind: 'other', reason: 'delete_without_table' };
  }
  return { kind: 'delete', table };
}

function classifyInsert(ast: AstNode): ClassifiedStatement {
  const table = tableNameFromNode(ast['table']);
  if (table === undefined) {
    return { kind: 'other', reason: 'insert_without_table' };
  }
  const upsert =
    ast['conflict'] !== undefined || ast['onDuplicateUpdate'] !== undefined;
  return {
    kind: 'write',
    table,
    op: upsert ? 'upsert' : 'insert',
    softDelete: false,
  };
}

function classifyUpdate(ast: AstNode): ClassifiedStatement {
  const table = tableNameFromNode(ast['table']);
  if (table === undefined) {
    return { kind: 'other', reason: 'update_without_table' };
  }
  return {
    kind: 'write',
    table,
    op: 'update',
    softDelete: setAssignsDeletedAt(ast['set']),
  };
}

function collectSelectTables(ast: AstNode): string[] {
  const tables = new Set<string>();
  collectFromTables(ast['from'], tables);
  const withClause = ast['with'];
  if (Array.isArray(withClause)) {
    for (const cte of withClause) {
      const cteNode = asNode(cte);
      const stmt = asNode(cteNode?.['stmt']);
      if (stmt !== undefined) collectFromTables(stmt['from'], tables);
    }
  }
  return [...tables].sort();
}

function classifySelect(ast: AstNode): ClassifiedStatement {
  const cols = columnNames(ast['columns']);
  const selectsStar = cols.includes('*') || cols.length === 0;
  return {
    kind: 'read',
    tables: collectSelectTables(ast),
    selectsStar,
    hasDeletedAtColumn: selectsStar || cols.includes('deleted_at'),
    hasDeletedAtPredicate: hasDeletedAtInWhere(ast['where']),
    hasLimit: selectHasLimit(ast['limit']),
    hasOrderBy: selectHasOrderBy(ast),
  };
}

function classifyAst(ast: AstNode): ClassifiedStatement {
  const type = String(ast['type'] ?? '').toLowerCase();
  if (type === 'delete') return classifyDelete(ast);
  if (type === 'insert') return classifyInsert(ast);
  if (type === 'update') return classifyUpdate(ast);
  if (type === 'select') return classifySelect(ast);
  return { kind: 'other', reason: `unsupported_${type || 'unknown'}` };
}

const AST_CACHE_MAX = 256;
const MAX_AST_TABLE_WALK_DEPTH = 64;
const MAX_AST_CTE_VISITS = 1_000_000;
const astCache = new Map<string, AstNode>();

function touchCache(text: string, node: AstNode): void {
  if (astCache.has(text)) astCache.delete(text);
  else if (astCache.size >= AST_CACHE_MAX) {
    const oldest = astCache.keys().next().value;
    if (oldest !== undefined) astCache.delete(oldest);
  }
  astCache.set(text, node);
}

export function parseSqlAst(query: SqlTextSource): AstNode | undefined {
  const text = sqlTextForAst(query);
  const hit = astCache.get(text);
  if (hit !== undefined) {
    touchCache(text, hit);
    return hit;
  }
  try {
    const ast = sqlParser().astify(text, { database: 'PostgreSQL' });
    const first = asArray(ast)[0];
    const node = asNode(first);
    if (node === undefined) return undefined;
    touchCache(text, node);
    return node;
  } catch {
    return undefined;
  }
}

export function classify(
  query: SqlTextSource,
  _dialect: SqlAstDialect = 'postgresql'
): ClassifiedStatement {
  const text = sqlTextForAst(query);
  const cached = astCache.get(text);
  if (cached !== undefined) {
    touchCache(text, cached);
    return classifyAst(cached);
  }
  try {
    const ast = sqlParser().astify(text, { database: 'PostgreSQL' });
    const first = asArray(ast)[0];
    const node = asNode(first);
    if (node === undefined) {
      return { kind: 'other', reason: 'empty_ast' };
    }
    touchCache(text, node);
    return classifyAst(node);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { kind: 'other', reason: `parse_error:${message}` };
  }
}

function cteNameOf(cte: unknown): string | undefined {
  const name = asNode(asNode(cte)?.['name'])?.['value'];
  return typeof name === 'string' ? name : undefined;
}

function cteNamesOf(record: AstNode): string[] {
  const withClause = record['with'];
  if (!Array.isArray(withClause)) return [];
  return withClause
    .map(cteNameOf)
    .filter((name): name is string => name !== undefined);
}

function collectCteStep(
  node: unknown,
  out: Set<string>,
  pending: unknown[]
): void {
  if (Array.isArray(node)) {
    for (const item of node) pending.push(item);
    return;
  }
  const record = asNode(node);
  if (record === undefined) return;
  for (const name of cteNamesOf(record)) out.add(name);
  for (const value of Object.values(record)) pending.push(value);
}

function commonTableExpressionNames(root: unknown, out: Set<string>): void {
  const pending: unknown[] = [root];
  for (let visits = 0; visits < MAX_AST_CTE_VISITS; visits++) {
    if (pending.length === 0) return;
    collectCteStep(pending.pop(), out, pending);
  }
  assert.ok(pending.length === 0, 'AST common table expression walk limit');
}

const TABLE_LIST_ENTRY = /^[a-z]+::[^:]*::(.+)$/;
const sourceTablesCache = new Map<string, readonly string[] | null>();

function touchSourceTablesCache(
  text: string,
  tables: readonly string[] | null
): void {
  if (sourceTablesCache.has(text)) sourceTablesCache.delete(text);
  else if (sourceTablesCache.size >= AST_CACHE_MAX) {
    const oldest = sourceTablesCache.keys().next().value;
    if (oldest !== undefined) sourceTablesCache.delete(oldest);
  }
  sourceTablesCache.set(text, tables);
}

export function selectSourceTables(
  query: SqlTextSource
): readonly string[] | null {
  const text = sqlTextForAst(query);
  if (sourceTablesCache.has(text)) {
    const hit = sourceTablesCache.get(text) ?? null;
    touchSourceTablesCache(text, hit);
    return hit;
  }
  const ast = parseSqlAst(query);
  if (ast === undefined || String(ast['type']).toLowerCase() !== 'select') {
    touchSourceTablesCache(text, null);
    return null;
  }
  let entries: string[];
  try {
    entries = sqlParser().tableList(text, { database: 'PostgreSQL' });
  } catch {
    touchSourceTablesCache(text, null);
    return null;
  }
  const ctes = new Set<string>();
  commonTableExpressionNames(ast, ctes);
  const tables = new Set<string>();
  for (const entry of entries) {
    const name = TABLE_LIST_ENTRY.exec(entry)?.[1];
    if (name !== undefined && !ctes.has(name)) tables.add(name);
  }
  const sorted = [...tables].sort();
  touchSourceTablesCache(text, sorted);
  return sorted;
}

export function hasReturningClause(query: Sql<unknown>): boolean {
  return /\bRETURNING\b/i.test(query.sql);
}

export type UnquotedScan = {
  readonly multiStatement: boolean;
  readonly hasComments: boolean;
  readonly unquoted: string;
};

type ScanState = {
  quote: "'" | '"' | null;
  skipNext: boolean;
  seenSemi: boolean;
  hasComments: boolean;
  multiStatement: boolean;
  start: number;
  readonly chunks: string[];
};

function stepQuoted(text: string, index: number, state: ScanState): void {
  if (text[index] !== state.quote) return;
  if (text[index + 1] === state.quote) {
    state.skipNext = true;
    return;
  }
  state.quote = null;
  state.start = index + 1;
}

function isCommentStart(text: string, index: number): boolean {
  const ch = text[index];
  const next = text[index + 1];
  return (ch === '-' && next === '-') || (ch === '/' && next === '*');
}

function stepUnquoted(text: string, index: number, state: ScanState): void {
  const ch = text[index];
  if (ch === "'" || ch === '"') {
    state.chunks.push(text.slice(state.start, index), ' ');
    state.quote = ch;
    return;
  }
  if (isCommentStart(text, index)) state.hasComments = true;
  if (state.seenSemi && ch !== undefined && !/\s/.test(ch)) {
    state.multiStatement = true;
    return;
  }
  if (ch === ';') state.seenSemi = true;
}

export function scanUnquotedSql(text: string): UnquotedScan | null {
  const state: ScanState = {
    quote: null,
    skipNext: false,
    seenSemi: false,
    hasComments: false,
    multiStatement: false,
    start: 0,
    chunks: [],
  };
  for (let i = 0; i < text.length; i += 1) {
    if (state.skipNext) {
      state.skipNext = false;
      continue;
    }
    if (state.quote !== null) stepQuoted(text, i, state);
    else stepUnquoted(text, i, state);
    if (state.multiStatement) {
      return {
        multiStatement: true,
        hasComments: state.hasComments,
        unquoted: '',
      };
    }
  }
  if (state.quote !== null) return null;
  state.chunks.push(text.slice(state.start));
  return {
    multiStatement: false,
    hasComments: state.hasComments,
    unquoted: state.chunks.join(''),
  };
}
