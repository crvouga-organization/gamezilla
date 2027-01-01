import { expect, test } from 'bun:test';
import { resetSqlAnalysisCache, sqlParseCount } from './sql-analyze';
import type { SqlCatalog, SqlColumnType, SqlTable } from './sql-catalog';
import { STEP_LIMIT } from './sql-resolve-types';
import { explainSql, sqlVerifyViolations } from './sql-verify';

function table(
  columns: ReadonlyArray<readonly [string, SqlColumnType]>,
  retired: ReadonlyArray<readonly [string, SqlColumnType]> = []
): SqlTable {
  return {
    columns: new Map(columns),
    retired: new Map(retired),
    uniqueKeys: [['id']],
    indexes: [],
  };
}

function catalog(
  extra: ReadonlyArray<readonly [string, SqlTable]> = []
): SqlCatalog {
  return {
    fingerprint: 'fixture',
    tables: new Map([
      [
        'books',
        table([
          ['id', 'text'],
          ['title', 'text'],
          ['pages', 'integer'],
          ['active', 'boolean'],
          ['published_at', 'timestamp'],
        ]),
      ],
      [
        'loans',
        table([
          ['id', 'text'],
          ['book_id', 'text'],
          ['user_id', 'text'],
        ]),
      ],
      ...extra,
    ]),
  };
}

function violations(
  text: string,
  tables: SqlCatalog = catalog(),
  path = 'product/play/example-shared/src/query.ts'
): string[] {
  return sqlVerifyViolations([{ path, text }], {
    catalog: tables,
    read: () => null,
  });
}

function rules(text: string, tables?: SqlCatalog, path?: string): string[] {
  return violations(text, tables, path).map(
    (violation) => violation.split(': ')[1] ?? ''
  );
}

const SQL_IMPORT =
  "import sql, { ident, idents, raw, unsafe } from '@platform/sql-shared/sql';\n";

test('join and bulk of static lists keep a parseable shape', () => {
  const text = `import sql, { join, bulk } from '@platform/sql-shared/sql';
    const updated = sql\`UPDATE books SET \${join([sql\`title = \${'a'}\`, sql\`pages = \${1}\`])} WHERE id = \${'b'}\`;
    const inserted = sql\`INSERT INTO books (id, title) VALUES \${bulk([['a', 'b']])}\`;
    const conflict = sql\`INSERT INTO books (id, title) VALUES (\${'a'}, \${'b'}) ON CONFLICT (id) DO NOTHING\`;
  `;
  const explained = explainSql(
    [{ path: 'product/play/example-shared/src/query.ts', text }],
    { read: () => null }
  );
  expect(explained.statements.map((statement) => statement.sql)).toEqual([
    'UPDATE books SET title = ?,pages = ? WHERE id = ?',
    'INSERT INTO books (id, title) VALUES (?,?)',
    'INSERT INTO books (id, title) VALUES (?, ?) ON CONFLICT (id) DO NOTHING',
  ]);
  expect(rules(text)).not.toContain('sql-parse');
  expect(rules(text)).not.toContain('sql-sqlite-parse');
});

test('a nested sql fragment is part of the outer statement', () => {
  const explained = explainSql(
    [
      {
        path: 'product/play/example-shared/src/query.ts',
        text: `${SQL_IMPORT}export const q = sql\`SELECT id FROM books WHERE \${sql\`title = \${'x'}\`}\`;\n`,
      },
    ],
    { read: () => null }
  );
  expect(explained.statements.map((statement) => statement.sql)).toEqual([
    'SELECT id FROM books WHERE title = ?',
  ]);
});

test('idents accepts a static qualified map and a defineTable name', () => {
  const text = `${SQL_IMPORT}
    const game = defineTable({ name: 'books', columns: { title: 'text' } });
    const cols = ['id', 'title'] as const;
    export const named = sql\`SELECT id FROM \${ident(game.name)}\`;
    export const qualified = sql\`SELECT \${idents(cols.map((column) => \`g.\${column}\`))} FROM books AS g\`;
  `;
  const explained = explainSql(
    [{ path: 'product/play/example-shared/src/query.ts', text }],
    { read: () => null }
  );
  expect(explained.statements.map((statement) => statement.sql)).toEqual([
    'SELECT id FROM books',
    'SELECT g.id, g.title FROM books AS g',
  ]);
});

test('a typed fragment is checked in the statement that uses it', () => {
  const using = (column: string) => `
    import sql, { type Sql } from '@platform/sql-shared/sql';
    const isLong = () => sql<Record<string, unknown>>\`b.${column} > 0\`;
    export function load(userId: string) {
      return sql\`SELECT b.id FROM books AS b WHERE b.id = \${userId} AND \${isLong()} ORDER BY b.id\`;
    }
  `;
  expect(rules(using('pages'))).toEqual([]);
  expect(rules(using('page_count'))).toContain('sql-unknown-column');
});

test('a common table may bring its own', () => {
  const among = (table: string) => `
    import sql, { type Sql } from '@platform/sql-shared/sql';
    function readers(userId: string) {
      return sql<{ readonly id: string }>\`
        WITH lent AS (SELECT l.book_id AS id FROM loans AS l WHERE l.user_id = \${userId})
        SELECT b.id FROM lent JOIN books AS b ON b.id = lent.id
        UNION
        SELECT b.id FROM ${table} JOIN books AS b ON b.id = ${table}.id
      \`;
    }
    export function load(userId: string) {
      return sql\`
        WITH visible AS (\${readers(userId)})
        SELECT b.id, b.title FROM visible JOIN books AS b ON b.id = visible.id ORDER BY b.id\`;
    }
  `;
  expect(rules(among('lent'))).toEqual([]);
  expect(rules(among('borrowed'))).toContain('sql-unknown-table');
});

test('a value map and a fragment map stay analyzable', () => {
  const text = `import sql, { join } from '@platform/sql-shared/sql';
    declare const ids: readonly string[];
    declare const rows: readonly { title: string }[];
    const assignments = rows.map((row) => sql\`title = \${row.title}\`);
    export const listed = sql\`SELECT id FROM books WHERE id IN (\${join(ids.map((id) => id))})\`;
    export const updated = sql\`UPDATE books SET \${join(assignments, ', ')} WHERE id = \${'b'}\`;
  `;
  const explained = explainSql(
    [{ path: 'product/play/example-shared/src/query.ts', text }],
    { read: () => null }
  );
  expect(explained.statements.map((statement) => statement.sql)).toEqual([
    'SELECT id FROM books WHERE id IN (?)',
    'UPDATE books SET title = ? WHERE id = ?',
  ]);
  expect(rules(text)).not.toContain('sql-opaque-fragment');
});

test('annotated value lists and chunked value lists are parameters', () => {
  const text = `import sql, { join } from '@platform/sql-shared/sql';
    declare function runSqlChunks(items: readonly string[], size: number, run: (chunk: readonly string[]) => Promise<void>): Promise<void>;
    export async function load(ids: readonly string[]) {
      return sql\`SELECT id FROM books WHERE id IN (\${join(ids)})\`;
    }
    const setIds: string[] = [];
    await runSqlChunks(setIds, 200, async (chunk) => {
      await runSqlChunks(setIds, 200, async (nested) => {
        return sql\`UPDATE books SET title = \${'a'} WHERE id IN (\${join(nested)})\`;
      });
      return sql\`UPDATE books SET title = \${'a'} WHERE id IN (\${join(chunk)})\`;
    });
  `;
  const explained = explainSql(
    [{ path: 'product/play/example-shared/src/query.ts', text }],
    { read: () => null }
  );
  expect(explained.statements.map((statement) => statement.sql)).toEqual([
    'SELECT id FROM books WHERE id IN (?)',
    'UPDATE books SET title = ? WHERE id IN (?)',
    'UPDATE books SET title = ? WHERE id IN (?)',
  ]);
  expect(rules(text)).not.toContain('sql-opaque-fragment');
});

test('WITH is visible to every arm of a UNION', () => {
  const found = rules(
    `${SQL_IMPORT}export const q = sql\`WITH recent AS (SELECT id, title FROM books WHERE pages > \${1}) SELECT id FROM recent UNION ALL SELECT id FROM recent\`;\n`
  );
  expect(found).not.toContain('sql-unknown-table');
  expect(found).not.toContain('sql-unproven-column');
});

test('fixture files may create local tables and still reject raw selects', () => {
  const path = 'product/play/example-shared/tests/probe.test.ts';
  const setup = rules(
    `${SQL_IMPORT}export const setup = raw('CREATE TABLE probe (id TEXT)');\nexport const q = sql\`SELECT id FROM probe\`;\n`,
    catalog(),
    path
  );
  expect(setup).not.toContain('sql-raw');
  expect(setup).not.toContain('sql-unsafe');
  expect(setup).not.toContain('sql-unknown-table');
  expect(
    rules(
      `${SQL_IMPORT}export const q = raw('SELECT id FROM books');\n`,
      catalog(),
      path
    )
  ).toContain('sql-raw');
  expect(
    rules(`${SQL_IMPORT}export const q = sql\`SELECT id FROM probe\`;\n`)
  ).toContain('sql-unknown-table');
});

test('a long identifier line does not stall discovery', () => {
  const text = `const lexicon = '${'a'.repeat(80_000)}';\n`;
  expect(
    sqlVerifyViolations([
      { path: 'product/play/example-shared/src/lex.ts', text },
    ])
  ).toEqual([]);
});

test('an alias of the sql tag is still checked against the schema', () => {
  const found = rules(
    "import { default as query } from '@platform/sql-shared/sql';\nexport const q = query`SELECT missing FROM books`;\n"
  );
  expect(found).toContain('sql-unknown-column');
});

test('a re-export of the sql tag is still checked', () => {
  const files = new Map<string, string>([
    [
      'product/play/example-shared/src/alias.ts',
      "export { default } from '@platform/sql-shared/sql';\n",
    ],
  ]);
  const found = sqlVerifyViolations(
    [
      {
        path: 'product/play/example-shared/src/query.ts',
        text: "import sql from './alias';\nexport const q = sql`SELECT missing FROM books`;\n",
      },
    ],
    {
      catalog: catalog(),
      read: (path) => files.get(path) ?? null,
    }
  );
  expect(found.join('\n')).toContain('sql-unknown-column');
});

function rulesThroughLargeImport(emptyStatements: number): string[] {
  const bindings = `${';'.repeat(emptyStatements)}
    export { default as query, ident } from '@platform/sql-shared/sql';
    export { field as column };
    const field = 'missing';
    export const table = 'books';`;
  const text = `import { query, ident, column, table } from './bindings';
    export const q = query\`SELECT \${ident(column)} FROM \${ident(table)}\`;`;
  return sqlVerifyViolations(
    [{ path: 'product/play/example-shared/src/query.ts', text }],
    {
      catalog: catalog(),
      read: (path) => (path.endsWith('/bindings.ts') ? bindings : null),
    }
  ).map((violation) => violation.split(': ')[1] ?? '');
}

test('module loading visits non-export statements once and still checks imported SQL', () => {
  expect(rulesThroughLargeImport(STEP_LIMIT / 2)).toEqual([
    'sql-unknown-column',
  ]);
});

test('an oversized imported module still reports the analyzer walk limit', () => {
  expect(rulesThroughLargeImport(STEP_LIMIT)).toEqual(['sql-unsupported']);
});

test('a sql() call is rejected outside fixtures and allowed in a test probe', () => {
  const text = `${SQL_IMPORT}declare const name: string;\nexport const q = sql(['SELECT id FROM books WHERE ' + name]);\n`;
  expect(rules(text)).toContain('sql-call');
  expect(
    rules(text, catalog(), 'product/play/example-shared/tests/probe.test.ts')
  ).not.toContain('sql-call');
  expect(
    rules(`${SQL_IMPORT}export const q = sql\`SELECT id FROM books\`;\n`)
  ).not.toContain('sql-call');
});

test('string execution and raw execution are rejected outside the engine boundary', () => {
  const found = rules(
    `${SQL_IMPORT}declare const db: { query: (value: unknown) => void; run: (value: unknown) => void };\ndb.query('SELECT id FROM books');\ndb.run(raw('SELECT id FROM books'));\n`
  );
  expect(found).toContain('sql-untracked-exec');
  expect(found).toContain('sql-raw');
});

test('a string literal inside sql is a parameter, not spliced SQL', () => {
  const explained = explainSql(
    [
      {
        path: 'product/play/example-shared/src/query.ts',
        text: `${SQL_IMPORT}export const q = sql\`SELECT id FROM books WHERE title = \${'missing_column'}\`;\n`,
      },
    ],
    { read: () => null }
  );
  expect(explained.statements.map((statement) => statement.sql)).toEqual([
    'SELECT id FROM books WHERE title = ?',
  ]);
  expect(
    rules(
      `${SQL_IMPORT}export const q = sql\`SELECT id FROM books WHERE title = \${'missing_column'}\`;\n`
    )
  ).not.toContain('sql-unknown-column');
});

test('raw drop, dynamic ident, null comparison, unordered limit, and union are rejected', () => {
  const found = rules(
    `${SQL_IMPORT}
      export const dropped = raw('DROP TABLE books');
      export const dynamic = sql\`SELECT \${ident(Math.random().toString())} FROM books\`;
      export const missing = sql\`SELECT \${ident('missing')} FROM books\`;
      export const nulled = sql\`SELECT id FROM books WHERE title = NULL\`;
      export const limited = sql\`SELECT id FROM books LIMIT 10\`;
      export const exists = sql\`SELECT 1 FROM books LIMIT 1\`;
      export const ordered = sql\`SELECT id FROM books ORDER BY id LIMIT 10\`;
      export const pinned = sql\`SELECT id FROM books WHERE id = \${'b'} LIMIT 1\`;
      export const united = sql\`SELECT id FROM books WHERE title = \${'a'} UNION SELECT id FROM books WHERE title = \${'b'}\`;
      export const crossed = sql\`SELECT id FROM books WHERE title = \${'a'} UNION SELECT id FROM books WHERE pages = \${2}\`;
      export const titled = sql\`SELECT title FROM books WHERE id = \${'a'} UNION SELECT title FROM books WHERE id = \${'b'}\`;
      export const aliased = sql\`SELECT title AS id FROM books WHERE pages = \${1} UNION SELECT title AS id FROM books WHERE pages = \${2}\`;
      export const chained = sql\`SELECT id FROM books WHERE title = \${'a'} UNION SELECT id FROM books WHERE title = \${'b'} UNION SELECT id FROM books WHERE title = \${'c'} UNION SELECT id FROM books WHERE title = \${'d'}\`;
      export const columns = sql\`SELECT \${idents(['id', 'title'])} FROM books\`;
    `
  );
  expect(found).toContain('sql-raw');
  expect(found).toContain('sql-dynamic-ident');
  expect(found).toContain('sql-unknown-column');
  expect(found).toContain('sql-null-eq');
  expect(found).toContain('sql-unordered-limit');
  expect(found).toContain('sql-union-or');
  expect(found.filter((rule) => rule === 'sql-union-or')).toHaveLength(1);
  expect(found.filter((rule) => rule === 'sql-unordered-limit')).toHaveLength(
    1
  );
});

test('FOR UPDATE is rejected in product SQL and accepted as an engine parser gap', () => {
  const product = rules(
    `${SQL_IMPORT}export const q = sql\`SELECT id FROM books FOR UPDATE\`;\n`
  );
  expect(product).toContain('sql-parse');
  const engine = rules(
    `${SQL_IMPORT}export const q = sql\`SELECT id FROM books FOR UPDATE\`;\n`,
    catalog(),
    'platform/sql/sql-client-postgres-server/src/lock.ts'
  );
  expect(engine).not.toContain('sql-parse');
});

test('a fixture CREATE TABLE shadows a product table of the same name', () => {
  const tables = catalog([
    [
      'kv',
      table([
        ['id', 'text'],
        ['value', 'text'],
      ]),
    ],
  ]);
  const text = `import sql from '@platform/sql-shared/sql';
    const create = sql\`CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)\`;
    export const read = sql\`SELECT k, v FROM kv ORDER BY k\`;
    export const write = sql\`INSERT INTO kv (k, v) VALUES (\${'a'}, \${'b'})\`;
  `;
  const path = 'platform/sql/sql-client-contract-harness/tests/kv-fixture.ts';
  expect(rules(text, tables, path)).not.toContain('sql-unknown-column');
});

test('a fixture defineTable overrides a product table inside that package', () => {
  const tables = catalog([
    [
      'spaces',
      table([
        ['id', 'text'],
        ['title', 'text'],
        ['host_id', 'text'],
      ]),
    ],
  ]);
  const schema = `import { defineTable } from '@platform/db-schema-shared/define-table';
    export const spaces = defineTable({
      domain: 'spaces',
      name: 'spaces',
      columns: { title: 'text', owner_id: 'text' },
    });
  `;
  const query = `import sql from '@platform/sql-shared/sql';
    export const q = sql\`SELECT owner_id FROM spaces WHERE id = \${'s'}\`;
  `;
  const found = sqlVerifyViolations(
    [
      {
        path: 'platform/sync-engine/sync-engine-harness/src/schema.ts',
        text: schema,
      },
      {
        path: 'platform/sync-engine/sync-engine-harness/src/membership-query.ts',
        text: query,
      },
    ],
    { catalog: tables, read: () => null }
  );
  expect(found.join('\n')).not.toContain('sql-unknown-column');
  const product = sqlVerifyViolations(
    [{ path: 'product/spaces/spaces-shared/src/read.ts', text: query }],
    { catalog: tables, read: () => null }
  );
  expect(product.join('\n')).toContain('sql-unknown-column');
  const host = `import sql from '@platform/sql-shared/sql';
    export const q = sql\`SELECT host_id FROM spaces WHERE id = \${'s'}\`;
  `;
  const kept = sqlVerifyViolations(
    [
      {
        path: 'platform/sync-engine/sync-engine-harness/src/schema.ts',
        text: schema,
      },
      {
        path: 'platform/sync-engine/sync-engine-harness/src/membership-query.ts',
        text: host,
      },
    ],
    { catalog: tables, read: () => null }
  );
  expect(kept.join('\n')).not.toContain('sql-unknown-column');
});

test('json_each exposes only its portable columns for a bound set', () => {
  const query = (column: string, source: string) =>
    rules(`import sql from '@platform/sql-shared/sql';
      export const q = sql\`SELECT id FROM books
      WHERE id IN (SELECT saved.${column} FROM ${source} AS saved)\`;`);
  const ids = "json_each(${'[]'})";
  expect(query('atom', ids)).toEqual([]);
  expect(query('value', "json_each(${'[]'}, ${'$'})")).toEqual([]);
  expect(query('missing', ids)).toContain('sql-unknown-column');
  for (const other of [
    "other(${'[]'})",
    "custom.json_each(${'[]'})",
    'json_each(missing)',
    "json_each(${'[]'}, ${'$'}, ${'$'})",
  ]) {
    expect(query('atom', other)).toContain('sql-unproven-column');
  }
});

test('a value and null in one interpolation stay a parameter', () => {
  const text = `${SQL_IMPORT}const name = 'ada';
    export const q = sql\`SELECT id FROM books WHERE title = \${name} OR title = \${name === 'ada' ? name : null}\`;
  `;
  expect(rules(text)).not.toContain('sql-opaque-fragment');
});

test('nondeterministic SQL stays banned outside engine fixtures', () => {
  const text = `${SQL_IMPORT}export const q = sql\`SELECT now()\`;\n`;
  expect(rules(text)).toContain('sql-nondeterministic');
  expect(
    rules(
      text,
      catalog(),
      'platform/sql/sql-client-postgres-server/src/clock.ts'
    )
  ).toContain('sql-nondeterministic');
  expect(
    rules(
      text,
      catalog(),
      'platform/sql/sql-client-postgres-server/tests/clock.test.ts'
    )
  ).not.toContain('sql-nondeterministic');
});

test('a fixture probe with no FROM is not a schema column', () => {
  const text = `import sql from '@platform/sql-shared/sql';
    export const q = sql\`SELECT fail\`;
  `;
  expect(rules(text)).toContain('sql-unknown-column');
  expect(
    rules(
      text,
      catalog(),
      'platform/sql/sql-client-postgres-shared/tests/probe.test.ts'
    )
  ).not.toContain('sql-unknown-column');
});

test('engine-boundary raw SQL is accounted and fixture tables are allowed there', () => {
  const found = violations(
    `${SQL_IMPORT}export const setup = raw('PRAGMA foreign_keys = ON');\nexport const q = sql\`SELECT missing FROM not_a_table\`;\n`,
    catalog(),
    'platform/db/db-schema-shared/src/fixture.ts'
  );
  expect(found).toEqual([]);
});

test('schema changes change the diagnostic for the same statement', () => {
  const text = `${SQL_IMPORT}export const q = sql\`SELECT title FROM books\`;\n`;
  expect(rules(text)).not.toContain('sql-unknown-column');
  const withoutTitle = catalog([
    [
      'books',
      table([
        ['id', 'text'],
        ['pages', 'integer'],
      ]),
    ],
  ]);
  expect(rules(text, withoutTitle)).toContain('sql-unknown-column');
});

test('unknown functions, ambiguous columns, missing joins, and retired columns are rejected', () => {
  const retired = catalog([
    [
      'books',
      table(
        [
          ['id', 'text'],
          ['title', 'text'],
        ],
        [['isbn', 'text']]
      ),
    ],
  ]);
  const found = rules(
    `${SQL_IMPORT}
      export const fn = sql\`SELECT ifnull(title, 'x') FROM books\`;
      export const ambiguous = sql\`SELECT id FROM books b JOIN loans l ON b.id = l.book_id\`;
      export const joined = sql\`SELECT b.id FROM books b JOIN loans l\`;
      export const old = sql\`SELECT isbn FROM books\`;
    `,
    retired
  );
  expect(found).toContain('sql-unknown-function');
  expect(found).toContain('sql-ambiguous-column');
  expect(found).toContain('sql-missing-join');
  expect(found).toContain('sql-retired-column');
});

test('an interpolated subquery does not invent a schema column', () => {
  const text = `import type { Sql } from '@platform/sql-shared/sql';
    import sql from '@platform/sql-shared/sql';
    export function wrap(query: Sql<unknown>) {
      return sql\`SELECT *, deleted_at FROM (\${query}) AS _sync_q\`;
    }
  `;
  const found = rules(text);
  expect(found).not.toContain('sql-unproven-column');
  expect(found).not.toContain('sql-unknown-column');
  const mixed = `import type { Sql } from '@platform/sql-shared/sql';
    import sql from '@platform/sql-shared/sql';
    export function wrap(query: Sql<unknown>) {
      return sql\`SELECT title FROM books, (\${query}) AS q\`;
    }
  `;
  expect(rules(mixed)).toContain('sql-unproven-column');
});

test('a listed subquery projection rejects columns it does not output', () => {
  const known = `${SQL_IMPORT}export const q = sql\`SELECT id FROM (SELECT id FROM books) AS q\`;\n`;
  expect(rules(known)).not.toContain('sql-unknown-column');
  expect(rules(known)).not.toContain('sql-unproven-column');
  const missing = `${SQL_IMPORT}export const q = sql\`SELECT deleted_at FROM (SELECT id FROM books) AS q\`;\n`;
  expect(rules(missing)).toContain('sql-unknown-column');
  const star = `${SQL_IMPORT}export const q = sql\`SELECT deleted_at FROM (SELECT * FROM books) AS q\`;\n`;
  expect(rules(star)).toContain('sql-unproven-column');
  expect(
    rules(`${SQL_IMPORT}export const q = sql\`SELECT missing FROM books\`;\n`)
  ).toContain('sql-unknown-column');
  expect(
    rules(
      `${SQL_IMPORT}export const q = sql\`SELECT id FROM books LIMIT 10\`;\n`
    )
  ).toContain('sql-unordered-limit');
});

test('direct Sql construction and a direct driver import are rejected', () => {
  const found = rules(
    "import { Sql } from '@platform/sql-shared/sql';\nimport { Database } from 'bun:sqlite';\nexport const built = new Sql(['SELECT 1'], []);\nexport const db = Database;\n"
  );
  expect(found).toContain('sql-constructor');
  expect(found).toContain('sql-direct-driver');
});

test('a grouped join is limited only when every output key is ordered', () => {
  const text = `${SQL_IMPORT}export const q = sql\`
    WITH played AS (
      SELECT book_id, MAX(user_id) AS last_user
      FROM loans
      GROUP BY book_id
    )
    SELECT books.id
    FROM books
    INNER JOIN played p ON p.book_id = books.id
    ORDER BY books.id ASC, p.book_id ASC
    LIMIT 10
  \`;\n`;
  expect(rules(text)).not.toContain('sql-unordered-limit');
  const missing = text.replace(
    'ORDER BY books.id ASC, p.book_id ASC',
    'ORDER BY books.id ASC'
  );
  expect(rules(missing)).toContain('sql-unordered-limit');
});

test('identical statement text is parsed once', () => {
  resetSqlAnalysisCache();
  const text = `${SQL_IMPORT}export const q = sql\`SELECT id FROM books WHERE id = \${'b'}\`;\n`;
  rules(text);
  rules(text);
  expect(sqlParseCount()).toBe(1);
});

test('module loader ignores type-only imports and non-TypeScript asset imports', () => {
  const reads: string[] = [];
  const files: Readonly<Record<string, string>> = {
    'product/play/example-shared/src/query.ts': `import { sql } from '@platform/sql-shared/sql';
      import type { Unused } from './types';
      import styles from './card.module.css';
      export const q = sql\`SELECT id FROM books WHERE id = \${'b'}\`;
      export const cls = styles;
    `,
    'product/play/example-shared/src/types.ts':
      'export type Unused = string;\n',
    'product/play/example-shared/src/card.module.css':
      '.card { color: red; }\n@keyframes enter { from { opacity: 0; } }\n',
  };
  const found = sqlVerifyViolations(
    [
      {
        path: 'product/play/example-shared/src/query.ts',
        text: files['product/play/example-shared/src/query.ts'] ?? '',
      },
    ],
    {
      catalog: catalog(),
      read: (path) => {
        reads.push(path);
        return files[path] ?? null;
      },
    }
  );
  expect(found).toEqual([]);
  expect(reads).not.toContain('product/play/example-shared/src/types.ts');
  expect(reads).not.toContain(
    'product/play/example-shared/src/card.module.css'
  );
});
