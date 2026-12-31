// @io-wall-ok filesystem process locale

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { REPO_ROOT } from './lint-package-inputs';
import { isProductionSource } from './production-source';
import { repositoryWorkspace, sourceOwner } from './workspace-model';

export type SqlColumnType =
  | 'uuid'
  | 'text'
  | 'integer'
  | 'boolean'
  | 'timestamp'
  | 'json'
  | 'real'
  | 'blob'
  | 'numeric'
  | 'date';

export type SqlTable = {
  readonly columns: ReadonlyMap<string, SqlColumnType>;
  readonly retired: ReadonlyMap<string, SqlColumnType>;
  readonly uniqueKeys: readonly (readonly string[])[];
  readonly indexes: readonly (readonly string[])[];
};

export type SqlCatalog = {
  readonly tables: ReadonlyMap<string, SqlTable>;
  readonly fingerprint: string;
};

const IMPLICIT: readonly [string, SqlColumnType][] = [
  ['id', 'text'],
  ['created_at', 'timestamp'],
  ['updated_at', 'timestamp'],
  ['deleted_at', 'timestamp'],
];

const COLUMN_TYPE_LIST = [
  'uuid',
  'text',
  'integer',
  'boolean',
  'timestamp',
  'json',
  'real',
  'blob',
  'numeric',
  'date',
] as const;

function columnToken(value: string): SqlColumnType | null {
  for (const token of COLUMN_TYPE_LIST) {
    if (token === value) return token;
  }
  return null;
}

const SQL_CATALOG_GLOBS = [
  ...repositoryWorkspace()
    .packages.filter((pkg) => pkg.tier === 'product')
    .map((pkg) => pkg.dir + '/src/**/*table*.ts'),
  'product/play/game-session-app-module-shared/src/game-session-seats.ts',
  'product/play/game-session-app-module-shared/src/lesson-completions.ts',
  'platform/sign-in/sign-in-inhouse-shared/src/tables.ts',
  'platform/db/entity-store-shared/src/tables.ts',
  'platform/kv/kv-shared/src/tables.ts',
  'platform/matchmaking/matchmaking-sql-shared/src/tables.ts',
  'platform/outbox/outbox-shared/src/tables.ts',
  'platform/sync-engine/sync-engine-snapshots-client/src/local-schema.ts',
  'platform/sync-engine/sync-engine-shared/src/tables.ts',
] as const;

export function isSqlCatalogSource(path: string): boolean {
  if (!isProductionSource(path)) return false;
  if (path.includes('/tests/')) return false;
  const pkg = sourceOwner(path);
  if (pkg?.layer === 'harness') return false;
  if (
    pkg?.tier === 'platform' &&
    /^(?:db-schema|db-indexes|sql-client)-/.test(
      pkg.dir.split('/').at(-1) ?? ''
    )
  )
    return false;
  if (path.endsWith('/define-table.ts')) return false;
  return pkg?.tier === 'product' || pkg?.tier === 'platform';
}

function propName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return null;
}

function stringLiteral(node: ts.Expression): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text;
  return null;
}

function property(
  object: ts.ObjectLiteralExpression,
  name: string
): ts.Expression | null {
  for (const element of object.properties) {
    if (!ts.isPropertyAssignment(element)) continue;
    if (propName(element.name) === name) return element.initializer;
  }
  return null;
}

function columnType(expr: ts.Expression, path: string): SqlColumnType {
  const direct = columnToken(stringLiteral(expr) ?? '');
  if (stringLiteral(expr) !== null && direct !== null) return direct;
  const nested = nestedColumnType(expr);
  if (nested !== null) return nested;
  throw new Error(`${path}: column type is not a schema token`);
}

function nestedColumnType(expr: ts.Expression): SqlColumnType | null {
  if (!ts.isObjectLiteralExpression(expr)) return null;
  const typeExpr = property(expr, 'type');
  if (typeExpr === null) return null;
  const nested = stringLiteral(typeExpr);
  if (nested === null) return null;
  return columnToken(nested);
}

function stringArray(expr: ts.Expression, path: string): string[] {
  if (!ts.isArrayLiteralExpression(expr))
    throw new Error(`${path}: expected an array of column names`);
  return expr.elements.map((element, index) => {
    if (!ts.isStringLiteral(element))
      throw new Error(`${path}[${String(index)}]: expected a string`);
    return element.text;
  });
}

function indexList(expr: ts.Expression, path: string): string[][] {
  if (!ts.isArrayLiteralExpression(expr))
    throw new Error(`${path}: expected an index list`);
  return expr.elements.map((element, index) => {
    if (ts.isStringLiteral(element)) return [element.text];
    return stringArray(element, `${path}[${String(index)}]`);
  });
}

function retiredColumns(
  expr: ts.Expression | null,
  path: string
): Map<string, SqlColumnType> {
  const retired = new Map<string, SqlColumnType>();
  if (expr === null) return retired;
  if (!ts.isArrayLiteralExpression(expr))
    throw new Error(`${path}: retiredColumns must be an array`);
  for (const element of expr.elements) {
    if (!ts.isObjectLiteralExpression(element))
      throw new Error(`${path}: retired column must be an object`);
    const nameExpr = property(element, 'name');
    const typeExpr = property(element, 'type');
    if (nameExpr === null || typeExpr === null)
      throw new Error(`${path}: retired column needs name and type`);
    const name = stringLiteral(nameExpr);
    if (name === null) throw new Error(`${path}: retired name must be literal`);
    retired.set(name, columnType(typeExpr, path));
  }
  return retired;
}

function tableFromObject(
  object: ts.ObjectLiteralExpression,
  path: string
): { name: string; table: SqlTable } {
  const nameExpr = property(object, 'name');
  const columnsExpr = property(object, 'columns');
  if (nameExpr === null || columnsExpr === null)
    throw new Error(`${path}: defineTable needs name and columns`);
  const name = stringLiteral(nameExpr);
  if (name === null) throw new Error(`${path}: table name must be a literal`);
  if (!ts.isObjectLiteralExpression(columnsExpr))
    throw new Error(`${path}: columns must be an object literal`);
  const columns = new Map<string, SqlColumnType>();
  for (const [implicit, type] of IMPLICIT) columns.set(implicit, type);
  for (const element of columnsExpr.properties) {
    if (!ts.isPropertyAssignment(element))
      throw new Error(`${path}: column entries must be literals`);
    const column = propName(element.name);
    if (column === null)
      throw new Error(`${path}: column name must be literal`);
    columns.set(column, columnType(element.initializer, `${path}.${column}`));
  }
  const indexes = optionalIndexes(
    property(object, 'indexes'),
    `${path}.indexes`
  );
  const unique = optionalIndexes(
    property(object, 'uniqueIndexes'),
    `${path}.uniqueIndexes`
  );
  return {
    name,
    table: {
      columns,
      retired: retiredColumns(property(object, 'retiredColumns'), path),
      uniqueKeys: [['id'], ...unique],
      indexes,
    },
  };
}

function optionalIndexes(expr: ts.Expression | null, path: string): string[][] {
  if (expr === null) return [];
  return indexList(expr, path);
}

function mergedColumns(
  left: ReadonlyMap<string, SqlColumnType>,
  right: ReadonlyMap<string, SqlColumnType>,
  unionColumns: boolean
): Map<string, SqlColumnType> {
  const columns = new Map<string, SqlColumnType>();
  for (const [name, type] of left) {
    if (unionColumns || right.has(name)) columns.set(name, type);
  }
  if (!unionColumns) return columns;
  for (const [name, type] of right) {
    if (!columns.has(name)) columns.set(name, type);
  }
  return columns;
}

function combineTables(
  left: SqlTable,
  right: SqlTable,
  unionColumns: boolean
): SqlTable {
  const columns = mergedColumns(left.columns, right.columns, unionColumns);
  const retired = mergedColumns(left.retired, right.retired, unionColumns);
  const rightKeys = new Set(right.uniqueKeys.map((key) => key.join('\0')));
  return {
    columns,
    retired,
    uniqueKeys: left.uniqueKeys.filter((key) => rightKeys.has(key.join('\0'))),
    indexes: [],
  };
}

function recordDefineTable(
  node: ts.Node,
  path: string,
  tables: Map<string, SqlTable>
): void {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return;
  if (node.expression.text !== 'defineTable') return;
  const argument = node.arguments[0];
  if (argument === undefined || !ts.isObjectLiteralExpression(argument)) return;
  try {
    const defined = tableFromObject(argument, path);
    const prior = tables.get(defined.name);
    tables.set(
      defined.name,
      prior === undefined
        ? defined.table
        : combineTables(prior, defined.table, true)
    );
  } catch {
    return;
  }
}

const SYNTAX_WALK_LIMIT = 20_000;

function pushSyntaxChildren(pending: ts.Node[], node: ts.Node): void {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    children.push(child);
  });
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child = children[index];
    if (child !== undefined) pending.push(child);
  }
}

function walkSyntax(
  source: ts.SourceFile,
  visit: (node: ts.Node) => void
): void {
  const pending: ts.Node[] = [source];
  for (let steps = 0; steps < SYNTAX_WALK_LIMIT; steps += 1) {
    const node = pending.pop();
    if (node === undefined) return;
    visit(node);
    pushSyntaxChildren(pending, node);
  }
  throw new Error('syntax walk exceeded the analyzer walk limit');
}

function fixtureTablesInSource(
  path: string,
  text: string
): ReadonlyMap<string, SqlTable> {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const tables = new Map<string, SqlTable>();
  walkSyntax(source, (node) => {
    recordDefineTable(node, path, tables);
  });
  return tables;
}

function packageRoot(path: string): string {
  return sourceOwner(path)?.dir ?? path.split('/src/')[0] ?? path;
}

function absorbTables(
  into: Map<string, SqlTable>,
  tables: ReadonlyMap<string, SqlTable>
): void {
  for (const [name, table] of tables) {
    const prior = into.get(name);
    into.set(
      name,
      prior === undefined ? table : combineTables(prior, table, true)
    );
  }
}

function collectFixtureTables(
  sources: readonly { readonly path: string; readonly text: string }[],
  fixture: (path: string) => boolean,
  own: Map<string, ReadonlyMap<string, SqlTable>>,
  packages: Map<string, Map<string, SqlTable>>
): void {
  for (const source of sources) {
    if (!fixture(source.path)) continue;
    const tables = fixtureTablesInSource(source.path, source.text);
    if (tables.size === 0) continue;
    own.set(source.path, tables);
    const key = packageRoot(source.path);
    const merged = packages.get(key) ?? new Map<string, SqlTable>();
    absorbTables(merged, tables);
    packages.set(key, merged);
  }
}

function overlayFixtureFile(
  path: string,
  own: ReadonlyMap<string, ReadonlyMap<string, SqlTable>>,
  packages: ReadonlyMap<string, Map<string, SqlTable>>,
  defined: Map<string, ReadonlyMap<string, SqlTable>>
): void {
  const pkg = packages.get(packageRoot(path));
  const file = own.get(path);
  if (pkg === undefined && file === undefined) return;
  const local = new Map(pkg ?? []);
  if (file === undefined) {
    defined.set(path, local);
    return;
  }
  for (const [name, table] of file) local.set(name, table);
  defined.set(path, local);
}

export function fixtureSchemaByPath(
  sources: readonly { readonly path: string; readonly text: string }[],
  fixture: (path: string) => boolean
): ReadonlyMap<string, ReadonlyMap<string, SqlTable>> {
  const own = new Map<string, ReadonlyMap<string, SqlTable>>();
  const packages = new Map<string, Map<string, SqlTable>>();
  collectFixtureTables(sources, fixture, own, packages);
  const defined = new Map<string, ReadonlyMap<string, SqlTable>>();
  for (const source of sources) {
    if (!fixture(source.path)) continue;
    overlayFixtureFile(source.path, own, packages, defined);
  }
  return defined;
}

function recordStrictTable(
  node: ts.Node,
  path: string,
  tables: Map<string, SqlTable>
): void {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return;
  if (node.expression.text !== 'defineTable') return;
  const argument = node.arguments[0];
  if (argument === undefined || !ts.isObjectLiteralExpression(argument)) return;
  const defined = tableFromObject(argument, path);
  if (tables.has(defined.name))
    throw new Error(`${path}: duplicate table ${defined.name}`);
  tables.set(defined.name, defined.table);
}

function tablesInSource(path: string, text: string): SqlCatalog['tables'] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const tables = new Map<string, SqlTable>();
  walkSyntax(source, (node) => {
    recordStrictTable(node, path, tables);
  });
  return tables;
}

export function sqlCatalogFiles(root: string): string[] {
  const result = spawnSync(
    'git',
    [
      'grep',
      '--untracked',
      '--exclude-standard',
      '-z',
      '-l',
      '-F',
      'defineTable(',
      '--',
      '*.ts',
      '*.tsx',
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  if (result.status !== 0 && result.status !== 1)
    throw new Error('git grep defineTable failed');
  return result.stdout
    .split('\0')
    .filter((path) => path.length > 0 && isSqlCatalogSource(path))
    .sort();
}

function fingerprintOf(tables: ReadonlyMap<string, SqlTable>): string {
  const parts: string[] = [];
  for (const name of [...tables.keys()].sort()) {
    const table = tables.get(name);
    if (table === undefined) continue;
    const columns = [...table.columns.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([column, type]) => `${column}:${type}`)
      .join(',');
    const retired = [...table.retired.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([column, type]) => `${column}:${type}`)
      .join(',');
    parts.push(`${name}|${columns}|${retired}`);
  }
  return parts.join('\n');
}

function createCatalogCache(): { current: SqlCatalog | null } {
  return { current: null };
}

const catalogCache = createCatalogCache();

function readCatalogTables(): Map<string, SqlTable> {
  const tables = new Map<string, SqlTable>();
  for (const path of sqlCatalogFiles(REPO_ROOT)) {
    const text = readFileSync(join(REPO_ROOT, path), 'utf8');
    for (const [name, table] of tablesInSource(path, text)) {
      if (tables.has(name))
        throw new Error(`duplicate table ${name} in ${path}`);
      tables.set(name, table);
    }
  }
  return tables;
}

export function loadSqlCatalog(): SqlCatalog {
  if (catalogCache.current !== null) return catalogCache.current;
  const tables = readCatalogTables();
  catalogCache.current = { tables, fingerprint: fingerprintOf(tables) };
  return catalogCache.current;
}

export function catalogCovers(path: string): boolean {
  const normalized = path.replaceAll('\\', '/');
  return SQL_CATALOG_GLOBS.some((glob) => globToRegExp(glob).test(normalized));
}

function globToRegExp(glob: string): RegExp {
  const pattern = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '{{GLOBSTAR}}')
    .replace(/\*\*/g, '{{GLOBSTAR}}')
    .replace(/\*/g, '[^/]*')
    .replace(/\{\{GLOBSTAR\}\}/g, '(?:.*/)?');
  return new RegExp(`^${pattern}$`);
}
