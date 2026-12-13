import type { Report } from './sql-analyze-report';
import type { SqlTable } from './sql-catalog';
import type { SqlStatement } from './sql-resolve';

export type Node = {
  [key: string]: unknown | undefined;
  args?: unknown;
  as?: unknown;
  ast?: unknown;
  column?: unknown;
  columns?: unknown;
  db?: unknown;
  distinct?: unknown;
  expr?: unknown;
  from?: unknown;
  groupby?: unknown;
  having?: unknown;
  join?: unknown;
  left?: unknown;
  limit?: unknown;
  name?: unknown;
  _next?: unknown;
  on?: unknown;
  operator?: unknown;
  orderby?: unknown;
  prefix?: unknown;
  returning?: unknown;
  right?: unknown;
  set?: unknown;
  set_op?: unknown;
  stmt?: unknown;
  table?: unknown;
  type?: unknown;
  using?: unknown;
  value?: unknown;
  values?: unknown;
  where?: unknown;
  with?: unknown;
};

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

export function isStar(value: unknown): boolean {
  if (!isNode(value)) return false;
  const expr = isNode(value.expr) ? value.expr : value;
  const ref = columnRef(expr);
  return ref?.name === '*';
}
