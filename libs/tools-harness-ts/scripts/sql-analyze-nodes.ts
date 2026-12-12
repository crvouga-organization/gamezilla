import type { Report } from './sql-analyze-report';
import type { SqlTable } from './sql-catalog';
import type { SqlStatement } from './sql-resolve';

export type Node = Record<string, unknown>;

export type Columns = ReadonlyMap<string, string>;

export type CteShape = {
  readonly columns: Columns | null;
  readonly uniqueKeys: readonly (readonly string[])[];
};

export type Rel = {
  readonly alias: string;
  readonly columns: Columns | null;
  readonly retired: ReadonlySet<string>;
  readonly uniqueKeys: readonly (readonly string[])[];
  readonly parameter?: boolean;
};

export type Scope = {
  readonly local: readonly Rel[];
  readonly outer: readonly Rel[];
  readonly aliases?: ReadonlySet<string>;
};

export type Ctx = {
  readonly statement: SqlStatement;
  readonly catalog: ReadonlyMap<string, SqlTable>;
  readonly ctes: ReadonlyMap<string, CteShape>;
  readonly report: Report;
  readonly engine: boolean;
  readonly fixture: boolean;
  readonly localTables: ReadonlySet<string>;
  readonly localDefined: ReadonlyMap<string, SqlTable>;
};

export const FUNCTIONS = new Set([
  'count',
  'sum',
  'min',
  'max',
  'avg',
  'total',
  'coalesce',
  'nullif',
  'cast',
  'lower',
  'upper',
  'length',
  'char_length',
  'substr',
  'substring',
  'trim',
  'ltrim',
  'rtrim',
  'replace',
  'abs',
  'round',
  'typeof',
  'iif',
  'instr',
  'json_extract',
  'exists',
]);

export function isNode(value: unknown): value is Node {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function isNullish(value: unknown): boolean {
  return value === null || value === undefined;
}

export function identOf(value: unknown): string | null {
  if (typeof value === 'string') return value.toLowerCase();
  if (!isNode(value)) return null;
  const expr = value.expr;
  if (isNode(expr) && typeof expr.value === 'string')
    return expr.value.toLowerCase();
  if (typeof value.value === 'string') return value.value.toLowerCase();
  return null;
}

export function columnRef(
  node: Node
): { table: string | null; name: string } | null {
  if (node.type !== 'column_ref') return null;
  const name = identOf(node.column);
  if (name === null) return null;
  return { table: identOf(node.table), name };
}

export function functionName(node: Node): string | null {
  if (typeof node.name === 'string') return node.name.toLowerCase();
  if (!isNode(node.name)) return null;
  const parts = node.name.name;
  if (!Array.isArray(parts) || parts.length === 0) return null;
  return identOf(parts[parts.length - 1]);
}

export function fromItems(value: unknown): Node[] {
  return asArray(value).filter(isNode);
}

export function pushReverse(
  pending: unknown[],
  values: readonly unknown[]
): void {
  for (let index = values.length - 1; index >= 0; index -= 1)
    pending.push(values[index]);
}

export function unionTables(fixture: SqlTable, product: SqlTable): SqlTable {
  const columns = new Map(fixture.columns);
  for (const [name, type] of product.columns) {
    if (!columns.has(name)) columns.set(name, type);
  }
  const retired = new Map(fixture.retired);
  for (const [name, type] of product.retired) {
    if (!retired.has(name)) retired.set(name, type);
  }
  return {
    columns,
    retired,
    uniqueKeys: unionKeys(fixture.uniqueKeys, product.uniqueKeys),
    indexes: [],
  };
}

function unionKeys(
  left: readonly (readonly string[])[],
  right: readonly (readonly string[])[]
): string[][] {
  const uniqueKeys: string[][] = [];
  const seen = new Set<string>();
  for (const key of [...left, ...right]) {
    const token = key.join('\0');
    if (seen.has(token)) continue;
    seen.add(token);
    uniqueKeys.push([...key]);
  }
  return uniqueKeys;
}

export function tableColumns(table: SqlTable): Map<string, string> {
  const columns = new Map<string, string>();
  for (const [name, type] of table.columns)
    columns.set(name.toLowerCase(), type);
  return columns;
}

export function retiredNames(table: SqlTable): Set<string> {
  return new Set([...table.retired.keys()].map((name) => name.toLowerCase()));
}

export function lowerKeys(keys: readonly (readonly string[])[]): string[][] {
  return keys.map((key) => key.map((column) => column.toLowerCase()));
}

export function tableName(item: Node): string | null {
  if (typeof item.table !== 'string') return null;
  const name = item.table.toLowerCase();
  const db = typeof item.db === 'string' ? item.db.toLowerCase() : null;
  if (db === 'public') return name;
  return name.startsWith('public.') ? name.slice('public.'.length) : name;
}

export function itemAlias(item: Node): string | null {
  if (typeof item.as !== 'string' || item.as === '') return null;
  return item.as.toLowerCase();
}

export function isStar(value: unknown): boolean {
  if (!isNode(value)) return false;
  const expr = isNode(value.expr) ? value.expr : value;
  const ref = columnRef(expr);
  return ref?.name === '*';
}

export function selectItemName(value: unknown): string | null {
  if (!isNode(value)) return null;
  if (typeof value.as === 'string' && value.as !== '')
    return value.as.toLowerCase();
  const expr = isNode(value.expr) ? value.expr : value;
  const ref = columnRef(expr);
  if (ref !== null && ref.name !== '*') return ref.name;
  return null;
}

export function selectAliases(select: Node): ReadonlySet<string> {
  const names = new Set<string>();
  for (const column of asArray(select.columns)) {
    if (!isNode(column) || typeof column.as !== 'string' || column.as === '')
      continue;
    names.add(column.as.toLowerCase());
  }
  return names;
}

export function sourceColumnName(value: unknown): string | null {
  if (!isNode(value)) return null;
  const expr = isNode(value.expr) ? value.expr : value;
  const ref = columnRef(expr);
  if (ref === null || ref.name === '*') return null;
  return ref.name;
}

export function projection(
  select: Node,
  relations: readonly Rel[]
): Columns | null {
  const columns = asArray(select.columns);
  if (columns.length === 1 && isStar(columns[0])) {
    const only = relations.length === 1 ? relations[0] : undefined;
    return only?.columns ?? null;
  }
  return namedProjection(columns);
}

function namedProjection(columns: readonly unknown[]): Columns | null {
  const projected = new Map<string, string>();
  for (const column of columns) {
    if (isStar(column)) return null;
    const name = selectItemName(column);
    if (name === null) return null;
    projected.set(name, 'unknown');
  }
  return projected;
}

export function directKeys(
  select: Node,
  relations: readonly Rel[]
): readonly (readonly string[])[] {
  const relation = relations.length === 1 ? relations[0] : undefined;
  if (relation === undefined) return [];
  const columns = asArray(select.columns);
  if (columns.length === 1 && isStar(columns[0])) return relation.uniqueKeys;
  return keysFromOutputs(relation, outputNames(columns));
}

function outputNames(columns: readonly unknown[]): Map<string, string> {
  const outputOf = new Map<string, string>();
  for (const column of columns) rememberOutput(outputOf, column);
  return outputOf;
}

function rememberOutput(outputOf: Map<string, string>, column: unknown): void {
  const expr = isNode(column) && isNode(column.expr) ? column.expr : column;
  const ref = isNode(expr) ? columnRef(expr) : null;
  const output = selectItemName(column);
  if (ref === null || output === null) return;
  outputOf.set(ref.name, output);
}

function keysFromOutputs(
  relation: Rel,
  outputOf: ReadonlyMap<string, string>
): (readonly string[])[] {
  const keys: (readonly string[])[] = [];
  for (const key of relation.uniqueKeys) {
    const mapped = mapKey(key, outputOf);
    if (mapped !== null) keys.push(mapped);
  }
  return keys;
}

function mapKey(
  key: readonly string[],
  outputOf: ReadonlyMap<string, string>
): string[] | null {
  if (!key.every((column) => outputOf.has(column))) return null;
  return key.map((column) => outputOf.get(column) ?? column);
}

export function sameKey(
  left: readonly string[],
  right: readonly string[]
): boolean {
  return (
    left.length === right.length &&
    left.every((column, index) => column === right[index])
  );
}

export function hasLimit(select: Node): boolean {
  if (!isNode(select.limit)) return false;
  return asArray(select.limit.value).length > 0;
}

export function singleTable(select: Node): string | null {
  const item = fromItems(select.from)[0];
  if (item === undefined || !isNullish(item.join)) return null;
  return tableName(item);
}
