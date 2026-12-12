import ts from 'typescript';
import { walkSyntax } from './bounded-walk';
import { isFixtureSqlPath } from './sql-boundary';
import {
  defineTableObjects,
  type SqlColumnType,
  type SqlTable,
  tableFromObject,
} from './sql-catalog';
import type { SqlModules } from './sql-modules';
import { isNode, parseCreateTable } from './sql-parse';

export type LocalTables = ReadonlyMap<string, SqlTable>;

type Declared = { readonly name: string; readonly table: SqlTable };

const CREATE_TABLE = /^\s*create\s+(?:temp(?:orary)?\s+)?table\b/i;
const IMPORT_LIMIT = 500;

const DECLARED_TYPES: ReadonlyMap<string, SqlColumnType> = new Map([
  ['TEXT', 'text'],
  ['VARCHAR', 'text'],
  ['INT', 'integer'],
  ['INTEGER', 'integer'],
  ['BIGINT', 'integer'],
  ['REAL', 'real'],
  ['DOUBLE PRECISION', 'real'],
  ['BOOLEAN', 'boolean'],
  ['BLOB', 'blob'],
  ['NUMERIC', 'numeric'],
  ['TIMESTAMP', 'timestamp'],
  ['JSON', 'json'],
  ['UUID', 'uuid'],
  ['DATE', 'date'],
]);

function columnName(value: unknown): string | null {
  if (!isNode(value)) return null;
  const column = value['column'];
  if (typeof column === 'string') return column;
  if (!isNode(column) || !isNode(column['expr'])) return null;
  const name = column['expr']['value'];
  return typeof name === 'string' ? name : null;
}

function declaredType(definition: unknown): SqlColumnType {
  const data = isNode(definition) ? definition['dataType'] : undefined;
  const name = typeof data === 'string' ? data.toUpperCase() : '';
  return DECLARED_TYPES.get(name) ?? 'text';
}

function keyed(entry: Readonly<Record<string, unknown>>): boolean {
  return ['primary_key', 'unique_or_primary', 'unique'].some(
    (field) => typeof entry[field] === 'string'
  );
}

function constraintKey(entry: unknown): string[] {
  if (!isNode(entry) || entry['resource'] !== 'constraint') return [];
  const type = String(entry['constraint_type']).toLowerCase();
  if (type !== 'primary key' && type !== 'unique') return [];
  const definition = entry['definition'];
  if (!Array.isArray(definition)) return [];
  return definition.flatMap((column) => columnName(column) ?? []);
}

type CreatedColumn = {
  readonly name: string;
  readonly type: SqlColumnType;
  readonly unique: boolean;
};

function createdColumn(entry: unknown): CreatedColumn | null {
  if (!isNode(entry) || entry['resource'] !== 'column') return null;
  const name = columnName(entry['column']);
  if (name === null) return null;
  const type = declaredType(entry['definition']);
  return { name, type, unique: keyed(entry) };
}

function createdTable(text: string): Declared | null {
  const ast = parseCreateTable(text);
  const tables = ast?.['table'];
  const definitions = ast?.['create_definitions'];
  if (!Array.isArray(tables) || !Array.isArray(definitions)) return null;
  const first: unknown = tables[0];
  const name = isNode(first) ? first['table'] : undefined;
  if (typeof name !== 'string') return null;
  const columns = new Map<string, SqlColumnType>();
  const uniqueKeys: string[][] = [];
  for (const entry of definitions) {
    const key = constraintKey(entry);
    if (key.length > 0) uniqueKeys.push(key);
    const column = createdColumn(entry);
    if (column === null) continue;
    columns.set(column.name, column.type);
    if (column.unique) uniqueKeys.push([column.name]);
  }
  return {
    name,
    table: { columns, retired: new Map(), uniqueKeys, indexes: [] },
  };
}

function definedObject(
  object: ts.ObjectLiteralExpression,
  path: string
): Declared | null {
  try {
    return tableFromObject(object, path);
  } catch {
    return null;
  }
}

function declaredIn(source: ts.SourceFile): readonly Declared[] {
  const found = defineTableObjects(source).flatMap(
    (object) => definedObject(object, source.fileName) ?? []
  );
  walkSyntax(source, (node) => {
    if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node))
      return;
    if (!CREATE_TABLE.test(node.text)) return;
    const created = createdTable(node.text);
    if (created !== null) found.push(created);
  });
  return found;
}

function sameKey(left: readonly string[], right: readonly string[]): boolean {
  return left.join('\n') === right.join('\n');
}

export function mergedTable(left: SqlTable, right: SqlTable): SqlTable {
  return {
    columns: new Map([...left.columns, ...right.columns]),
    retired: new Map([...left.retired, ...right.retired]),
    uniqueKeys: left.uniqueKeys.filter((key) =>
      right.uniqueKeys.some((other) => sameKey(key, other))
    ),
    indexes: [...left.indexes, ...right.indexes],
  };
}

function merged(
  paths: readonly string[],
  declared: (path: string) => readonly Declared[]
): Map<string, SqlTable> {
  const tables = new Map<string, SqlTable>();
  for (const { name, table } of paths.flatMap(declared)) {
    const previous = tables.get(name.toLowerCase());
    const next = previous === undefined ? table : mergedTable(previous, table);
    tables.set(name.toLowerCase(), next);
  }
  return tables;
}

function importClosure(path: string, modules: SqlModules): string[] {
  const seen = new Set([path]);
  const pending = [path];
  for (let step = 0; step < IMPORT_LIMIT; step++) {
    const next = pending.pop();
    if (next === undefined) break;
    for (const dependency of modules.facts(next)?.dependencies ?? []) {
      if (seen.has(dependency) || !isFixtureSqlPath(dependency)) continue;
      seen.add(dependency);
      pending.push(dependency);
    }
  }
  return [...seen];
}

function packageFixtures(path: string, paths: readonly string[]): string[] {
  const root = `${path.split('/').slice(0, 2).join('/')}/src/`;
  if (!root.includes('harness')) return [];
  return paths.filter((other) => other.startsWith(root));
}

export function createLocalTables(
  modules: SqlModules,
  paths: readonly string[]
): (path: string) => LocalTables {
  const cache = new Map<string, readonly Declared[]>();
  const declared = (path: string) => {
    const hit = cache.get(path);
    if (hit !== undefined) return hit;
    const source = modules.facts(path)?.source;
    const found = source === undefined ? [] : declaredIn(source);
    cache.set(path, found);
    return found;
  };
  return (path) =>
    merged(
      [...importClosure(path, modules), ...packageFixtures(path, paths)],
      declared
    );
}
