import { expect, test } from 'bun:test';
import { discoverSql } from './sql-resolve';
import { SQL_FILE, STEP_LIMIT, STEP_LIMIT_DETAIL } from './sql-resolve-types';

const path = 'example/query.ts';

function discoverThroughImport(emptyStatements: number) {
  const bindings = `${';'.repeat(emptyStatements)}
    export { default as query, ident, raw } from '@platform/sql-shared/sql';
    export { field as column };
    const field = 'title';
    export const table = 'books';`;
  const files = new Map([
    ['example/bindings.ts', bindings],
    [SQL_FILE, ''],
  ]);
  const text = `import { query, ident, column, table, raw } from './bindings';
    export const q = query\`SELECT \${ident(column)} FROM \${ident(table)}\`;`;
  return discoverSql({
    sources: [{ path, text }],
    read: (name) => files.get(name) ?? null,
    engine: () => false,
  });
}

test('the export pass skips unrelated statements and preserves SQL bindings and diagnostics', () => {
  const found = discoverThroughImport(STEP_LIMIT / 2);
  expect(found.statements).toEqual([
    { path, line: 2, sql: 'SELECT title FROM books', engine: false },
  ]);
  expect(found.issues).toMatchObject([{ path, line: 1, rule: 'sql-raw' }]);
});

test('an oversized imported module still reports the analyzer walk limit', () => {
  expect(discoverThroughImport(STEP_LIMIT)).toEqual({
    statements: [],
    issues: [
      { path, line: 1, rule: 'sql-unsupported', detail: STEP_LIMIT_DETAIL },
    ],
  });
});
