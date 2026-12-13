import { expect, test } from 'bun:test';
import type { SqlCatalog } from './sql-catalog';
import { sqlVerifyViolations } from './sql-verify';

const PORTABLE = 'libs/example-shared-ts/src/query.ts';
const FIXTURE = 'libs/example-shared-ts/tests/query.test.ts';
const LEGACY = 'libs/example-shared-ts/tests/legacy.ts';
const SQL_IMPORT =
  "import sql, { bulk, empty, join } from '@pkgs/sql-root-shared-ts/sql';\n";

const CATALOG: SqlCatalog = {
  fingerprint: 'fixture',
  tables: new Map([
    [
      'books',
      {
        columns: new Map([
          ['id', 'text'],
          ['title', 'text'],
        ]),
        retired: new Map(),
        uniqueKeys: [['id']],
        indexes: [],
      },
    ],
  ]),
};

function rules(body: string, path = PORTABLE, other = ''): string[] {
  const sources = [{ path, text: `${SQL_IMPORT}${body}` }];
  return sqlVerifyViolations(sources, {
    catalog: CATALOG,
    read: (wanted) => (wanted === LEGACY ? other : null),
  }).map((violation) => violation.split(': ')[1] ?? '');
}

const OPAQUE = ['sql-opaque-fragment'];

test('join accepts lists the types prove are values', () => {
  const picked = (list: string) =>
    `export function q(ids: Map<string, number>) {\n  ${list}\n  return sql\`SELECT id FROM books WHERE id IN (\${join(owners)})\`;\n}\n`;
  expect(rules(picked('const owners = [...ids.keys()];'))).toEqual([]);
  expect(
    rules(picked("const owners = [sql`'a'`]; owners.push(sql`'b'`);"))
  ).toEqual(OPAQUE);
});

test('bulk rows built by a mapper have a visible width', () => {
  const insert = (rows: string) =>
    `export function q(extra: string[]) {\n  const rows = ${rows};\n  return sql\`INSERT INTO books (id, title) VALUES \${bulk(rows)}\`;\n}\n`;
  expect(
    rules(insert('Array.from({ length: 2 }, (_, i) => [String(i), extra[0]])'))
  ).toEqual([]);
  expect(rules(insert('extra.map((id) => [id, ...extra])'))).toEqual(OPAQUE);
});

test('a value or null conditional is a value, a value or fragment is not', () => {
  const picked = (other: string) =>
    `export function q(on: boolean) {\n  const value = on ? 'x' : ${other};\n  return sql\`SELECT id FROM books WHERE title = \${value}\`;\n}\n`;
  expect(rules(picked('null'))).toEqual([]);
  expect(rules(picked("sql`'y'`"))).toEqual(OPAQUE);
});

test('a fixture table adds columns without hiding the schema', () => {
  const created =
    'export const made = sql`CREATE TABLE books (id TEXT PRIMARY KEY, shelf TEXT)`;\n';
  const read = (column: string) =>
    `${created}export const q = sql\`SELECT ${column} FROM books\`;\n`;
  const found = (column: string) =>
    rules(read(column), FIXTURE).filter((rule) => rule !== 'sql-unsupported');
  expect(found('shelf, title')).toEqual([]);
  expect(found('absent')).toEqual(['sql-unknown-column']);
});

test('an imported legacy table does not replace the current schema', () => {
  const legacy =
    "export const OLD = defineTable({ name: 'books', columns: { shelf: 'text' } });\n";
  const read = (column: string) =>
    rules(
      `import { OLD } from './legacy';\nexport const q = sql\`SELECT ${column} FROM books\`;\n`,
      FIXTURE,
      legacy
    );
  expect(read('title, shelf')).toEqual([]);
  expect(read('absent')).toEqual(['sql-unknown-column']);
});

test('an absent fragment is accepted only where a null check excludes it', () => {
  const body = (use: string) =>
    `export function q(on: boolean) {\n  const extra = on ? sql\`title = 'a'\` : null;\n  const where = ${use};\n  return sql\`SELECT id FROM books \${where}\`;\n}\n`;
  expect(rules(body('extra === null ? empty : sql`WHERE ${extra}`'))).toEqual(
    []
  );
  expect(rules(body('sql`WHERE id = ${extra}`'))).toContain(
    'sql-opaque-fragment'
  );
});

test('only DO UPDATE needs a conflict target', () => {
  const insert = (tail: string) =>
    `export const q = sql\`INSERT INTO books (id, title) VALUES ('a', 'b') ON CONFLICT ${tail}\`;\n`;
  expect(rules(insert('DO NOTHING'))).toEqual([]);
  expect(rules(insert("DO UPDATE SET title = 'c'"))).toContain(
    'sql-unsupported'
  );
});

test('octet_length is portable and unknown functions are not', () => {
  const call = (name: string) =>
    `export const q = sql\`SELECT ${name}(title) AS n FROM books\`;\n`;
  expect(rules(call('octet_length'))).toEqual([]);
  expect(rules(call('bit_length'))).toEqual(['sql-unknown-function']);
});

test('managed columns may be read from an interpolated source', () => {
  const wrap = (column: string) =>
    `export function q(inner: Sql<unknown>) {\n  return sql\`SELECT ${column} FROM (\${inner}) AS wrapped\`;\n}\n`;
  expect(rules(wrap('deleted_at'))).toEqual([]);
  expect(rules(wrap('title'))).toEqual(['sql-unproven-column']);
});

test('sql() called as a function is for fixtures only', () => {
  const call = `export const q = sql(['SELECT id FROM books']);\n`;
  expect(rules(call)).toEqual(['sql-constructor']);
  expect(rules(call, FIXTURE)).toEqual([]);
});
