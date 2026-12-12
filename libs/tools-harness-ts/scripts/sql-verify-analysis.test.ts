import { expect, test } from 'bun:test';
import type { SqlCatalog, SqlColumnType, SqlTable } from './sql-catalog';
import { sqlVerifyViolations } from './sql-verify';

const PORTABLE = 'libs/example-shared-ts/src/query.ts';
const SQL_IMPORT =
  "import sql, { bulk, empty, ident, join } from '@pkgs/sql-root-shared-ts/sql';\n";

function table(
  columns: readonly (readonly [string, SqlColumnType])[],
  unique: readonly (readonly string[])[] = []
): SqlTable {
  return {
    columns: new Map([['id', 'text'], ...columns]),
    retired: new Map(),
    uniqueKeys: [['id'], ...unique],
    indexes: [],
  };
}

const CATALOG: SqlCatalog = {
  fingerprint: 'fixture',
  tables: new Map([
    [
      'books',
      table(
        [
          ['title', 'text'],
          ['pages', 'integer'],
          ['isbn', 'text'],
        ],
        [['isbn']]
      ),
    ],
    [
      'loans',
      table([
        ['book_id', 'text'],
        ['user_id', 'text'],
      ]),
    ],
  ]),
};

function rules(body: string, path = PORTABLE): string[] {
  return sqlVerifyViolations([{ path, text: `${SQL_IMPORT}${body}` }], {
    catalog: CATALOG,
    read: () => null,
  }).map((violation) => violation.split(': ')[1] ?? '');
}

function statement(text: string, path = PORTABLE): string[] {
  return rules(`export const q = sql\`${text}\`;\n`, path);
}

test('a delete reads one relation, so its columns are not ambiguous', () => {
  expect(statement("DELETE FROM books WHERE title <= 'a'")).toEqual([]);
  expect(statement('DELETE FROM books WHERE absent = 1')).toEqual([
    'sql-unknown-column',
  ]);
  expect(
    statement('SELECT id FROM books b JOIN loans l ON l.book_id = b.id')
  ).toContain('sql-ambiguous-column');
});

test('a FROM subquery is analyzed and supplies its columns', () => {
  expect(
    statement('SELECT s.title FROM (SELECT title FROM books) AS s')
  ).toEqual([]);
  expect(
    statement('SELECT s.pages FROM (SELECT title FROM books) AS s')
  ).toEqual(['sql-unknown-column']);
  expect(
    statement('SELECT s.x FROM (SELECT absent AS x FROM books) AS s')
  ).toEqual(['sql-unknown-column']);
});

test('a WHERE clause is checked however the statement is shaped', () => {
  expect(statement('SELECT id FROM books WHERE absent = 1')).toEqual([
    'sql-unknown-column',
  ]);
  expect(
    statement('SELECT b.id FROM books b WHERE b.title = NULL ORDER BY b.id')
  ).toEqual(['sql-null-eq']);
});

test('ORDER BY may name an output column but not an unknown one', () => {
  const grouped =
    'SELECT title AS label, COUNT(*) AS n FROM books GROUP BY title';
  expect(statement(`${grouped} ORDER BY label`)).toEqual([]);
  expect(statement(`${grouped} ORDER BY absent`)).toEqual([
    'sql-unknown-column',
  ]);
});

test('a typed local helper is composed into its caller', () => {
  const helper = (column: string) =>
    `const titled = () => sql<void>\`WHERE ${column} = 'a'\`;\nexport const q = sql\`SELECT id FROM books \${titled()}\`;\n`;
  expect(rules(helper('title'))).toEqual([]);
  expect(rules(helper('absent'))).toContain('sql-unknown-column');
});

test('every branch of a conditional fragment bound to a const is checked', () => {
  const body = (column: string) =>
    `export function q(all: boolean) {\n  const where = all ? empty : sql\`WHERE ${column} = 'a'\`;\n  return sql\`SELECT id FROM books \${where}\`;\n}\n`;
  expect(rules(body('title'))).toEqual([]);
  expect(rules(body('absent'))).toEqual(['sql-unknown-column']);
});

test('a default argument decides which identifier a helper names', () => {
  const helper =
    "const by = (column: 'title' | 'absent' = 'title') => {\n  const name = column === 'absent' ? ident('absent') : ident('title');\n  return sql`${name} = 'a'`;\n};\n";
  const use = (call: string) =>
    `${helper}export const q = sql\`SELECT id FROM books WHERE \${${call}}\`;\n`;
  expect(rules(use('by()'))).toEqual([]);
  expect(rules(use("by('absent')"))).toContain('sql-unknown-column');
});

test('a fragment that is only composed is not analyzed on its own', () => {
  const part = 'const picked = sql`SELECT id FROM chosen`;\n';
  const composed = `${part}export const q = sql\`WITH chosen AS (SELECT id FROM books) \${picked}\`;\n`;
  expect(rules(composed)).toEqual([]);
  expect(
    rules(`${composed}export const alone = sql\`\${picked} ORDER BY id\`;\n`)
  ).toContain('sql-unknown-table');
  expect(rules(`export ${part}${composed.slice(part.length)}`)).toContain(
    'sql-unknown-table'
  );
});

test('a helper that only forwards to another SQL helper is composed', () => {
  const body = (column: string) =>
    `const inner = () => sql<void>\`WHERE ${column} = 'a'\`;\nfunction outer(): SqlFragment {\n  return inner();\n}\nexport const q = sql\`SELECT id FROM books \${outer()}\`;\n`;
  expect(rules(body('title'))).toEqual([]);
  expect(rules(body('absent'))).toEqual(['sql-unknown-column']);
});
