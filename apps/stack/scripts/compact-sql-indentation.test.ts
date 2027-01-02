import { expect, test } from 'bun:test';
import { compactSqlIndentation } from './compact-sql-indentation';

const compact = (code: string) => compactSqlIndentation(code, 'query.tsx');

test('indentation leaves every line of a query, its parts and its values alone', () => {
  const query = [
    'const é = sql<Row>`',
    "      SELECT id, ' two  spaces ' AS label -- a note",
    '      FROM spaces',
    '      WHERE ${',
    '        open ? sql`',
    '          closed_at IS NULL',
    '        ` : raw(`',
    '          kept`)',
    '      } AND id = ${id}',
    '    `;',
  ].join('\n');
  expect(compact(query)).toBe(
    [
      'const é = sql<Row>`',
      "SELECT id, ' two  spaces ' AS label -- a note",
      'FROM spaces',
      'WHERE ${',
      '        open ? sql`',
      'closed_at IS NULL',
      '` : raw(`',
      '          kept`)',
      '      } AND id = ${id}',
      '`;',
    ].join('\n')
  );
});

test('a query with quoted text across lines, and other templates, stay as written', () => {
  for (const code of [
    "const q = sql`SELECT 'first\n    second' AS text`;",
    'const html = markup`<p>\n    text</p>`;',
    'const broken = sql`',
  ])
    expect(compact(code)).toBe(code);
});
