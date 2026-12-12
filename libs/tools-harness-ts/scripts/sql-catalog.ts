import ts from 'typescript';
import { walkSyntax } from './bounded-walk';
import { listFiles, REPO_ROOT, readText } from './lint-package-inputs';
import { isProductionSource } from './production-source';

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

const COLUMN_TYPES: readonly SqlColumnType[] = [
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
];

export const SQL_CATALOG_GLOBS = [
  'libs/*/src/**/*table*.ts',
  'libs/game-session-sub-shared-ts/src/game-session-seats.ts',
  'libs/game-session-sub-shared-ts/src/lesson-completions.ts',
  'pkgs/auth-inhouse-shared-ts/src/tables.ts',
  'pkgs/entity-store-shared-ts/src/tables.ts',
  'pkgs/kv-root-shared-ts/src/tables.ts',
  'pkgs/matchmaking-sql-shared-ts/src/tables.ts',
  'pkgs/outbox-shared-ts/src/tables.ts',
  'pkgs/sync-engine-shared-ts/src/tables.ts',
] as const;

export function isSqlCatalogSource(path: string): boolean {
  if (!isProductionSource(path)) return false;
  if (path.includes('/tests/')) return false;
  if (path.includes('-harness-')) return false;
  if (path.startsWith('pkgs/db-schema-')) return false;
  if (path.startsWith('pkgs/db-indexes-')) return false;
  if (path.startsWith('pkgs/sql-client-')) return false;
  if (path.endsWith('/define-table.ts')) return false;
  return path.startsWith('libs/') || path.startsWith('pkgs/');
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

function typeToken(value: string | null): SqlColumnType | undefined {
  return COLUMN_TYPES.find((type) => type === value);
}

function columnType(expr: ts.Expression, path: string): SqlColumnType {
  const direct = typeToken(stringLiteral(expr));
  if (direct !== undefined) return direct;
  if (ts.isObjectLiteralExpression(expr)) {
    const typeExpr = property(expr, 'type');
    const nested =
      typeExpr === null ? undefined : typeToken(stringLiteral(typeExpr));
    if (nested !== undefined) return nested;
  }
  throw new Error(`${path}: column type is not a schema token`);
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

function indexList(expr: ts.Expression | null, path: string): string[][] {
  if (expr === null) return [];
  if (!ts.isArrayLiteralExpression(expr))
    throw new Error(`${path}: expected an index list`);
  return expr.elements.map((element, index) => {
    if (ts.isStringLiteral(element)) return [element.text];
    return stringArray(element, `${path}[${String(index)}]`);
  });
}

function retiredColumn(
  element: ts.Expression,
  path: string
): [string, SqlColumnType] {
  if (!ts.isObjectLiteralExpression(element))
    throw new Error(`${path}: retired column must be an object`);
  const nameExpr = property(element, 'name');
  const typeExpr = property(element, 'type');
  if (nameExpr === null || typeExpr === null)
    throw new Error(`${path}: retired column needs name and type`);
  const name = stringLiteral(nameExpr);
  if (name === null) throw new Error(`${path}: retired name must be literal`);
  return [name, columnType(typeExpr, path)];
}

function retiredColumns(
  expr: ts.Expression | null,
  path: string
): Map<string, SqlColumnType> {
  if (expr === null) return new Map();
  if (!ts.isArrayLiteralExpression(expr))
    throw new Error(`${path}: retiredColumns must be an array`);
  return new Map(expr.elements.map((element) => retiredColumn(element, path)));
}

function declaredColumns(
  expr: ts.Expression,
  path: string
): Map<string, SqlColumnType> {
  if (!ts.isObjectLiteralExpression(expr))
    throw new Error(`${path}: columns must be an object literal`);
  const columns = new Map(IMPLICIT);
  for (const element of expr.properties) {
    if (!ts.isPropertyAssignment(element))
      throw new Error(`${path}: column entries must be literals`);
    const column = propName(element.name);
    if (column === null)
      throw new Error(`${path}: column name must be literal`);
    columns.set(column, columnType(element.initializer, `${path}.${column}`));
  }
  return columns;
}

export function tableFromObject(
  object: ts.ObjectLiteralExpression,
  path: string
): { name: string; table: SqlTable } {
  const nameExpr = property(object, 'name');
  const columnsExpr = property(object, 'columns');
  if (nameExpr === null || columnsExpr === null)
    throw new Error(`${path}: defineTable needs name and columns`);
  const name = stringLiteral(nameExpr);
  if (name === null) throw new Error(`${path}: table name must be a literal`);
  const unique = indexList(
    property(object, 'uniqueIndexes'),
    `${path}.uniqueIndexes`
  );
  return {
    name,
    table: {
      columns: declaredColumns(columnsExpr, path),
      retired: retiredColumns(property(object, 'retiredColumns'), path),
      uniqueKeys: [['id'], ...unique],
      indexes: indexList(property(object, 'indexes'), `${path}.indexes`),
    },
  };
}

export function defineTableObjects(
  source: ts.SourceFile
): readonly ts.ObjectLiteralExpression[] {
  const found: ts.ObjectLiteralExpression[] = [];
  walkSyntax(source, (node) => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return;
    if (node.expression.text !== 'defineTable') return;
    const [argument] = node.arguments;
    if (argument !== undefined && ts.isObjectLiteralExpression(argument))
      found.push(argument);
  });
  return found;
}

export function tablesInSource(
  path: string,
  text: string
): SqlCatalog['tables'] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const tables = new Map<string, SqlTable>();
  for (const object of defineTableObjects(source)) {
    const defined = tableFromObject(object, path);
    if (tables.has(defined.name))
      throw new Error(`${path}: duplicate table ${defined.name}`);
    tables.set(defined.name, defined.table);
  }
  return tables;
}

function catalogFiles(): readonly string[] {
  const listed = listFiles(SQL_CATALOG_GLOBS.map((glob) => `:(glob)${glob}`));
  if (listed === null) throw new Error('git ls-files failed');
  return listed.filter(isSqlCatalogSource).toSorted();
}

function byName<Value>(entries: ReadonlyMap<string, Value>): [string, Value][] {
  return [...entries].toSorted(([a], [b]) => (a < b ? -1 : Number(a > b)));
}

function described(columns: ReadonlyMap<string, SqlColumnType>): string {
  return byName(columns)
    .map(([column, type]) => `${column}:${type}`)
    .join(',');
}

function fingerprintOf(tables: ReadonlyMap<string, SqlTable>): string {
  return byName(tables)
    .map(
      ([name, table]) =>
        `${name}|${described(table.columns)}|${described(table.retired)}`
    )
    .join('\n');
}

function readCatalog(): SqlCatalog {
  const tables = new Map<string, SqlTable>();
  for (const path of catalogFiles()) {
    const text = readText(`${REPO_ROOT}/${path}`);
    if (text === null) throw new Error(`${path}: cannot be read`);
    for (const [name, table] of tablesInSource(path, text)) {
      if (tables.has(name))
        throw new Error(`duplicate table ${name} in ${path}`);
      tables.set(name, table);
    }
  }
  return { tables, fingerprint: fingerprintOf(tables) };
}

const loaded = new Map<'catalog', SqlCatalog>();

export function loadSqlCatalog(): SqlCatalog {
  const catalog = loaded.get('catalog') ?? readCatalog();
  loaded.set('catalog', catalog);
  return catalog;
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
