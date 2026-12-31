import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { indexFingerprintName } from '@platform/db-schema-shared/index-fingerprint';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import { assertClientSqlAllowed } from '@platform/db-schema-sqlite-shared/emit';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { raw } from '@platform/sql-shared/sql';

const NOTES = registerTables([
  defineTable({
    domain: 'notes',
    name: 'notes',
    columns: { body: 'text', title: 'text' },
    indexes: ['body'],
  }),
]);

const BASE =
  'id TEXT PRIMARY KEY, created_at TEXT, updated_at TEXT, deleted_at TEXT, body TEXT';

const REFUSED: readonly (readonly [string, readonly string[], RegExp])[] = [
  [
    'a table that is not STRICT',
    [`CREATE TABLE notes (id TEXT PRIMARY KEY NOT NULL, ${BASE.slice(20)})`],
    /notes: table is not STRICT/,
  ],
  [
    'a trigger',
    [
      `CREATE TABLE notes (${BASE}) STRICT`,
      'CREATE TRIGGER wipe AFTER INSERT ON notes BEGIN DELETE FROM notes; END',
    ],
    /notes\.wipe: a trigger changes or rejects rows/,
  ],
  [
    'a CHECK constraint',
    [`CREATE TABLE notes (${BASE},\n\tCHECK\n(length(body) < 3)) STRICT`],
    /notes: a CHECK constraint/,
  ],
  [
    'a foreign key that cascades',
    [
      'CREATE TABLE owners (id TEXT PRIMARY KEY) STRICT',
      `CREATE TABLE notes (${BASE}, FOREIGN KEY (body) REFERENCES owners (id) ON DELETE CASCADE) STRICT`,
    ],
    /notes: a foreign key/,
  ],
  [
    'a column default',
    [`CREATE TABLE notes (${BASE} DEFAULT 'filled') STRICT`],
    /notes: a column default/,
  ],
  [
    'a generated column',
    [`CREATE TABLE notes (${BASE}, shout TEXT AS (upper(body)) STORED) STRICT`],
    /notes: a generated column/,
  ],
  [
    'a column collation',
    [`CREATE TABLE notes (${BASE} COLLATE NOCASE) STRICT`],
    /notes: a column collation/,
  ],
  [
    'a key that replaces rows on collision',
    [
      `CREATE TABLE notes (id TEXT PRIMARY KEY ON CONFLICT REPLACE, ${BASE.slice(21)}) STRICT`,
    ],
    /notes: an ON CONFLICT clause/,
  ],
  [
    'a required column this build never writes',
    [`CREATE TABLE notes (${BASE}, required TEXT NOT NULL) STRICT`],
    /notes\.required: column is NOT NULL but this build never writes it/,
  ],
];

function open(statements: readonly string[]) {
  const db = new Database(':memory:');
  for (const statement of statements) db.run(statement);
  return { db, client: new SqlClientImplBunSqlite(db) };
}

function stored(db: Database): unknown {
  return db
    .query('SELECT type, name, sql FROM sqlite_master ORDER BY type, name')
    .all();
}

describe('sqlite refuses a table shape it did not create', () => {
  for (const [what, statements, refusal] of REFUSED) {
    test(`${what} is refused before any statement runs`, async () => {
      const { db, client } = open(statements);
      try {
        const before = stored(db);
        await expect(reconcileSqliteSchema(client, NOTES)).rejects.toThrow(
          refusal
        );
        expect(stored(db)).toEqual(before);
      } finally {
        db.close();
      }
    });
  }

  test('names that only look like those clauses are accepted', async () => {
    const { db, client } = open([
      `CREATE TABLE notes (${BASE}, conflict TEXT, generated TEXT, check_in TEXT, default_view TEXT, "references" TEXT, [as] TEXT, note TEXT /* DEFAULT CHECK ( */) STRICT -- COLLATE`,
    ]);
    try {
      await reconcileSqliteSchema(client, NOTES);
      expect(
        db
          .query<{ name: string }, []>(
            "SELECT name FROM pragma_table_info('notes')"
          )
          .all()
          .map(({ name }) => name)
      ).toContain('title');
    } finally {
      db.close();
    }
  });

  test('a trigger or constraint on a table this schema does not declare is none of its business', async () => {
    const { db, client } = open([
      'CREATE TABLE legacy (id TEXT PRIMARY KEY, n INTEGER DEFAULT 1 CHECK (n > 0))',
      'CREATE TRIGGER legacy_audit AFTER INSERT ON legacy BEGIN SELECT 1; END',
    ]);
    try {
      await reconcileSqliteSchema(client, NOTES);
      await reconcileSqliteSchema(client, NOTES);
    } finally {
      db.close();
    }
  });
});

function dropping(
  inner: SqlClient,
  lost: RegExp,
  transaction: SqlClient['transaction']
): SqlClient {
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: (q) => inner.query(q),
    prepare: (q) => inner.prepare(q),
    run: (q) =>
      lost.test(q.sql)
        ? Promise.resolve({ changes: 0, lastInsertRowid: 0 })
        : inner.run(q),
    transaction,
  };
}

function losing(client: SqlClient, lost: RegExp): SqlClient {
  return dropping(client, lost, (body) =>
    client.transaction((tx) =>
      body(dropping(tx, lost, (nested) => tx.transaction(nested)))
    )
  );
}

describe('sqlite commits only a database that reached the declared schema', () => {
  test('a column the engine never added rolls the whole reconcile back', async () => {
    const { db, client } = open([`CREATE TABLE notes (${BASE}) STRICT`]);
    try {
      const before = stored(db);
      await expect(
        sqlite(NOTES, losing(client, /ADD COLUMN title/)).reconcile()
      ).rejects.toThrow(
        'refused to commit: the database still needs add_column on notes'
      );
      expect(stored(db)).toEqual(before);
      await sqlite(NOTES, client).reconcile();
      expect(stored(db)).not.toEqual(before);
    } finally {
      db.close();
    }
  });

  test('an index the engine never built rolls the new table back with it', async () => {
    const { db, client } = open([]);
    try {
      await expect(
        sqlite(NOTES, losing(client, /^CREATE INDEX/)).reconcile()
      ).rejects.toThrow('refused to commit: the database still needs');
      expect(stored(db)).toEqual([]);
    } finally {
      db.close();
    }
  });
});

describe('sqlite runs only the statement shapes reconcile writes', () => {
  const permitted = [
    'CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT, n INTEGER) STRICT',
    'ALTER TABLE notes ADD COLUMN title TEXT',
    'UPDATE notes SET title = lower(body) WHERE title IS NULL',
    `UPDATE notes SET title = coalesce(trim("body"), ('it''s' || 1)) WHERE title IS NULL`,
    'CREATE UNIQUE INDEX ux_notes_0123456789abcdef ON notes (body, title)',
    'CREATE INDEX ix_notes_0123456789abcdef ON notes (body) WHERE deleted_at IS NULL AND title IS NULL',
  ];
  const refused = [
    'DROP TABLE notes',
    'DELETE FROM notes',
    'ALTER TABLE notes DROP COLUMN body',
    'ALTER TABLE notes RENAME TO old_notes',
    'ALTER TABLE notes ADD COLUMN title TEXT NOT NULL',
    "ALTER TABLE notes ADD COLUMN title TEXT DEFAULT 'x'",
    'CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT)',
    'CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT CHECK (body)) STRICT',
    'UPDATE notes SET title = lower(body)',
    'UPDATE notes SET title = lower(body) WHERE body IS NULL',
    "UPDATE notes SET title = 'x'; DELETE FROM notes WHERE title IS NULL",
    "UPDATE notes SET title = 'x' -- WHERE title IS NULL",
    "UPDATE notes SET title = 'x' /* */ WHERE title IS NULL",
    'CREATE INDEX ix_notes_0123456789abcdef ON notes (lower(body))',
    'CREATE TRIGGER wipe AFTER INSERT ON notes BEGIN DELETE FROM notes; END',
    'PRAGMA foreign_keys = OFF',
  ];
  for (const statement of permitted) {
    test(`permits ${statement}`, () => {
      expect(() => assertClientSqlAllowed(statement)).not.toThrow();
    });
  }
  for (const statement of refused) {
    test(`refuses ${statement}`, () => {
      expect(() => assertClientSqlAllowed(statement)).toThrow(
        'outside the reconcile statement shapes'
      );
    });
  }
});

function indexedNotes(columns: Record<string, 'text'>) {
  return registerTables([
    defineTable({ domain: 'notes', name: 'notes', columns, indexes: ['body'] }),
  ]);
}

const BODY_INDEX = indexFingerprintName('notes', ['body'], false);

const FOREIGN_SHAPES: readonly (readonly [string, string, RegExp])[] = [
  [
    'a column default',
    "ALTER TABLE notes ADD COLUMN extra TEXT DEFAULT 'filled'",
    /notes(\.extra)?: a column default fills in values no application wrote/,
  ],
  [
    'a CHECK constraint',
    "ALTER TABLE notes ADD COLUMN extra TEXT CHECK (extra <> 'no')",
    /a CHECK constraint can reject rows a supported application writes/,
  ],
  [
    'a foreign key',
    'ALTER TABLE notes ADD COLUMN extra TEXT REFERENCES notes (id)',
    /a foreign key can reject a write/,
  ],
  [
    'a plain index name that enforces uniqueness',
    `CREATE UNIQUE INDEX ${BODY_INDEX} ON notes (body)`,
    /carries a plain index name but enforces uniqueness/,
  ],
  [
    'a plain index name on other columns',
    `CREATE INDEX ${BODY_INDEX} ON notes (extra)`,
    /does not have the definition its name stands for/,
  ],
];

async function hasLaterColumn(client: SqlClient): Promise<boolean> {
  try {
    await client.query(raw<{ later: string }>('SELECT later FROM notes'));
    return true;
  } catch {
    return false;
  }
}

async function seedForeignShape(
  client: SqlClient,
  statement: string
): Promise<void> {
  await client.run(raw("INSERT INTO notes (id, body) VALUES ('n1', 'kept')"));
  if (statement.includes('INDEX')) {
    await client.run(raw('ALTER TABLE notes ADD COLUMN extra TEXT'));
    await client.run(raw(`DROP INDEX ${BODY_INDEX}`));
  }
  await client.run(raw(statement));
}

describe('sqlite keeps every row when it refuses a shape added after it created the table', () => {
  for (const [what, statement, refusal] of FOREIGN_SHAPES) {
    test(`${what} is refused twice and nothing is changed`, async () => {
      const { db, client } = open([]);
      const declared = indexedNotes({
        body: 'text',
        extra: 'text',
        later: 'text',
      });
      try {
        await reconcileSqliteSchema(client, indexedNotes({ body: 'text' }));
        await seedForeignShape(client, statement);
        await expect(reconcileSqliteSchema(client, declared)).rejects.toThrow(
          refusal
        );
        await expect(reconcileSqliteSchema(client, declared)).rejects.toThrow(
          refusal
        );
        expect(db.query('SELECT id, body FROM notes').all()).toEqual([
          { id: 'n1', body: 'kept' },
        ]);
        expect(await hasLaterColumn(client)).toBe(false);
      } finally {
        db.close();
      }
    });
  }
});
