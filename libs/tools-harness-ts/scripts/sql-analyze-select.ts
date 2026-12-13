import {
  asArray,
  type Columns,
  columnRef,
  isNode,
  isStar,
  type Node,
  type Rel,
} from './sql-analyze-nodes';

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
  const outputs = outputNames(columns);
  return withGroupedKey(select, keysFromOutputs(relation, outputs), outputs);
}

function withGroupedKey(
  select: Node,
  keys: readonly (readonly string[])[],
  outputs: ReadonlyMap<string, string>
): readonly (readonly string[])[] {
  const grouped = groupedKey(select, outputs);
  if (grouped === null) return keys;
  return [...keys, grouped];
}

function groupedKey(
  select: Node,
  outputs: ReadonlyMap<string, string>
): readonly string[] | null {
  const columns = groupColumns(select);
  if (columns.length === 0) return null;
  const key: string[] = [];
  for (const column of columns) {
    const name = groupedOutput(column, outputs);
    if (name === null) return null;
    key.push(name);
  }
  return key;
}

function groupColumns(select: Node): unknown[] {
  const group = select.groupby;
  if (!isNode(group)) return asArray(group);
  return asArray(group.columns);
}

function groupedOutput(
  column: unknown,
  outputs: ReadonlyMap<string, string>
): string | null {
  if (!isNode(column)) return null;
  const ref = columnRef(column);
  if (ref === null) return null;
  return outputs.get(ref.name) ?? null;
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
