import { fromItems, isNullish, type Node } from './sql-analyze-nodes';
import type { SqlTable } from './sql-catalog';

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

export function singleTable(select: Node): string | null {
  const item = fromItems(select.from)[0];
  if (item === undefined || !isNullish(item.join)) return null;
  return tableName(item);
}
