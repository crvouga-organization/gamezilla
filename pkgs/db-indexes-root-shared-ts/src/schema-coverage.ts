import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { AccessPath } from './types';

const PK_COL = 'id';
const SNAKE = /^[a-z][a-z0-9_]*$/;

export function orderColumnExtendsIndex(name: string): boolean {
  return name !== PK_COL;
}

export function isPkServed(path: {
  readonly equality: readonly string[];
  readonly range: readonly string[];
  readonly orderBy: readonly string[];
}): boolean {
  if (path.equality.includes(PK_COL)) return true;
  if (path.equality.length > 0) return false;
  const leading = path.range[0] ?? path.orderBy[0];
  return leading === PK_COL;
}

export function predicateServes(
  indexPredicate: string | null,
  pathPredicate: string | null
): boolean {
  return indexPredicate === null || indexPredicate === pathPredicate;
}

export function keyServes(
  indexColumns: readonly string[],
  keyColumns: readonly string[],
  equalityColumns: number
): boolean {
  assert.ok(
    equalityColumns >= 0 && equalityColumns <= keyColumns.length,
    'equalityColumns within key'
  );
  if (keyColumns.length === 0) return false;
  if (indexColumns.length < keyColumns.length) return false;
  const lookup = new Set(keyColumns.slice(0, equalityColumns));
  for (let i = 0; i < equalityColumns; i++) {
    if (!lookup.has(indexColumns[i] ?? '')) return false;
  }
  for (let i = equalityColumns; i < keyColumns.length; i++) {
    if (indexColumns[i] !== keyColumns[i]) return false;
  }
  return true;
}

export type SchemaIndex = {
  readonly table: string;
  readonly columns: readonly string[];
  readonly predicate?: string | null;
};

export function pathKeyColumns(path: AccessPath): readonly string[] {
  const pathArg: unknown = path;
  assert.ok(pathArg !== undefined, 'path required');
  const cols: string[] = [];
  const seen = new Set<string>();
  for (const item of path.equality) {
    const c = present(item, 'path.equality[i]');
    if (seen.has(c)) continue;
    seen.add(c);
    cols.push(c);
  }
  for (const item of path.range) {
    const c = present(item, 'path.range[i]');
    if (seen.has(c)) continue;
    seen.add(c);
    cols.push(c);
  }
  for (const item of path.orderBy) {
    const c = present(item, 'path.orderBy[i]');
    if (!orderColumnExtendsIndex(c) || seen.has(c)) continue;
    seen.add(c);
    cols.push(c);
  }
  return cols;
}

export function isPkOnlyPath(path: AccessPath): boolean {
  return isPkServed(path);
}

function schemaCoversPath(index: SchemaIndex, path: AccessPath): boolean {
  const indexArg: unknown = index;
  const pathArg: unknown = path;
  assert.ok(indexArg !== undefined, 'index required');
  assert.ok(pathArg !== undefined, 'path required');
  if (index.table !== path.table) return false;
  if (!predicateServes(index.predicate ?? null, path.partialPredicate)) {
    return false;
  }
  return keyServes(
    index.columns,
    pathKeyColumns(path),
    new Set(path.equality).size
  );
}

export function anySchemaCoversPath(
  indexes: readonly SchemaIndex[],
  path: AccessPath
): boolean {
  assert.ok(Array.isArray(indexes), 'indexes array');
  for (const item of indexes) {
    if (schemaCoversPath(present(item, 'indexes[i]'), path)) return true;
  }
  return false;
}

export function assertSnakeCaseTable(name: string, label: string): void {
  assert.ok(typeof name === 'string', `${label}: must be string`);
  assert.ok(name.length > 0, `${label}: non-empty`);
  assert.ok(SNAKE.test(name), `${label}: must be snake_case`, { name });
}

export function pkSchemaIndexes(
  tables: readonly string[]
): readonly SchemaIndex[] {
  assert.ok(Array.isArray(tables), 'tables array');
  const out: SchemaIndex[] = [];
  for (const item of tables) {
    const table = present(item, 'tables[i]');
    assertSnakeCaseTable(table, 'pkSchemaIndexes table');
    out.push({ table, columns: [PK_COL] });
  }
  return out;
}
