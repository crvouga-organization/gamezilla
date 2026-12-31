import { Database, type SQLQueryBindings } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { assert } from '@platform/assert-shared/singleton';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { createRecordingSqlClient } from '@platform/db-schema-shared/fake-sql-client';
import { indexFingerprintName } from '@platform/db-schema-shared/index-fingerprint';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { readSqliteCatalog } from '@platform/db-schema-sqlite-shared/catalog';
import {
  installEmptySqliteSchemas,
  restoreSqliteUniqueIndexes,
} from '@platform/db-schema-sqlite-shared/driver';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { Sql, Value } from '@platform/sql-shared/sql';

function toBinding(value: Value): SQLQueryBindings {
  if (value === undefined || value === null) return null;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  return assert.fail('SQLite binding must be a scalar or bytes', {
    valueType: typeof value,
  });
}

function toBindings(values: readonly Value[]): SQLQueryBindings[] {
  return values.map(toBinding);
}

function openSqlite() {
  const db = new Database(':memory:');
  db.run('PRAGMA foreign_keys = ON');
  const client = createRecordingSqlClient({
    query: <T extends Record<string, unknown>>(q: Sql<T>): Promise<T[]> =>
      Promise.resolve(
        db.query<T, SQLQueryBindings[]>(q.sql).all(...toBindings(q.values))
      ),
    run: (q) => {
      const result = db
        .query<unknown, SQLQueryBindings[]>(q.sql)
        .run(...toBindings(q.values));
      return Promise.resolve({
        changes: result.changes,
        lastInsertRowid: Number(result.lastInsertRowid),
      });
    },
  });
  return { db, client };
}

const notesSlice = registerTables([
  defineTable({
    domain: 'notes',
    name: 'notes',
    columns: { body: 'text' },
    indexes: ['body'],
  }),
  defineTable({
    domain: 'notes',
    name: 'notes_tags',
    columns: { note_id: 'text', label: 'text' },
    uniqueIndexes: [['note_id', 'label']],
  }),
]);

function addUnrelatedTables(db: Database, count: number): void {
  for (let i = 0; i < count; i++) {
    db.run(`CREATE TABLE other_${i} (id TEXT PRIMARY KEY, a TEXT, b TEXT)`);
    db.run(`CREATE INDEX other_${i}_a ON other_${i} (a)`);
    db.run(`CREATE UNIQUE INDEX other_${i}_b ON other_${i} (b)`);
  }
}

function rows(db: Database, table: string): unknown[] {
  return db.query(`SELECT * FROM "${table}" ORDER BY 1`).all();
}

function schemaSql(db: Database): unknown[] {
  return db
    .query(`SELECT type, name, sql FROM sqlite_master ORDER BY type, name`)
    .all();
}

test('unique key recovery retains NULL keys and rejects a partial namesake', async () => {
  const { db, client } = openSqlite();
  try {
    await reconcileSqliteSchema(client, notesSlice);
    const key = indexFingerprintName('notes_tags', ['note_id', 'label'], true);
    db.run(`DROP INDEX "${key}"`);
    db.run(`INSERT INTO notes_tags (id, note_id, label) VALUES
        ('a', 'note', 'same'), ('b', 'note', 'same'),
        ('c', 'note', NULL), ('d', 'note', NULL)`);
    await restoreSqliteUniqueIndexes(client, [notesSlice]);
    expect(db.query('SELECT id FROM notes_tags ORDER BY id').all()).toEqual([
      { id: 'b' },
      { id: 'c' },
      { id: 'd' },
    ]);
    client.clear();
    await restoreSqliteUniqueIndexes(client, [notesSlice]);
    expect(client.runCalls).toEqual([]);
    db.run(`DROP INDEX "${key}"`);
    db.run(
      `CREATE UNIQUE INDEX "${key}" ON notes_tags (note_id, label) WHERE deleted_at IS NULL`
    );
    await expect(
      restoreSqliteUniqueIndexes(client, [notesSlice])
    ).rejects.toThrow('unique index is missing or invalid');
    expect(client.runCalls).toEqual([]);
  } finally {
    db.close();
  }
});

describe('declared-only reconcile reads only what it owns', () => {
  test('steady-state work is the same with or without unrelated tables', async () => {
    // regression: sqlite-declared-only-reads-unrelated-tables
    const alone = openSqlite();
    await reconcileSqliteSchema(alone.client, notesSlice);
    alone.client.clear();
    await reconcileSqliteSchema(alone.client, notesSlice);

    const crowded = openSqlite();
    addUnrelatedTables(crowded.db, 40);
    await reconcileSqliteSchema(crowded.client, notesSlice);
    crowded.client.clear();
    await reconcileSqliteSchema(crowded.client, notesSlice);

    expect(crowded.client.calls).toEqual(alone.client.calls);
    expect(crowded.client.runCalls).toEqual([]);
  });

  test('an unrelated table whose name is not a plain identifier does not stop boot', async () => {
    // regression: sqlite-declared-only-reads-unrelated-tables
    const { db, client } = openSqlite();
    db.run(`CREATE TABLE "legacy-cache" (k TEXT PRIMARY KEY, v TEXT)`);
    db.run(`CREATE INDEX "legacy-cache by value" ON "legacy-cache" (v)`);
    db.run(`INSERT INTO "legacy-cache" VALUES ('a', 'kept')`);
    const before = schemaSql(db).filter((r) =>
      JSON.stringify(r).includes('legacy-cache')
    );

    await reconcileSqliteSchema(client, notesSlice);
    await reconcileSqliteSchema(client, notesSlice);

    expect(
      schemaSql(db).filter((r) => JSON.stringify(r).includes('legacy-cache'))
    ).toEqual(before);
    expect(rows(db, 'legacy-cache')).toEqual([{ k: 'a', v: 'kept' }]);
    expect(rows(db, 'notes')).toEqual([]);
    expect(rows(db, 'notes_tags')).toEqual([]);
  });
});

test('catalog reads table strictness without transferring DDL for each column', async () => {
  const { db, client } = openSqlite();
  try {
    db.run(
      "CREATE TABLE loose (id TEXT PRIMARY KEY, body TEXT DEFAULT 'STRICT')"
    );
    db.run('CREATE TABLE typed (id TEXT PRIMARY KEY, body TEXT) STRICT');
    db.run('CREATE VIEW preview AS SELECT * FROM typed');
    db.run('CREATE TEMP TABLE scratch (id TEXT)');
    const catalog = await readSqliteCatalog(client);
    expect([...catalog.allTableNames]).toEqual(['loose', 'typed']);
    expect(catalog.tables.get('loose')?.columns[0]?.nullable).toBe(true);
    expect(catalog.tables.get('typed')?.columns[0]?.nullable).toBe(false);
    const columns = client.calls[0];
    if (!columns) throw new Error('Expected a catalog query');
    expect(JSON.stringify(db.query(columns.sql).all())).not.toContain(
      'CREATE TABLE'
    );
  } finally {
    db.close();
  }
});

test('a clean database is installed once and never replaces populated tables on a second startup', async () => {
  const { db, client } = openSqlite();
  try {
    const accounts = registerTables([
      defineTable({
        domain: 'accounts',
        name: 'accounts',
        columns: { handle: 'text' },
        uniqueIndexes: ['handle'],
      }),
    ]);
    expect(
      await installEmptySqliteSchemas(client, [notesSlice, accounts])
    ).toBe(true);
    db.run("INSERT INTO accounts (id,handle) VALUES ('1','alice')");
    db.run("INSERT INTO notes (id, body) VALUES ('n','draft')");
    expect(() =>
      db.run("INSERT INTO accounts (id,handle) VALUES ('2','alice')")
    ).toThrow('UNIQUE');
    const before = schemaSql(db);
    client.clear();
    expect(
      await installEmptySqliteSchemas(client, [notesSlice, accounts])
    ).toBe(false);
    expect(client.runCalls).toHaveLength(0);
    expect(schemaSql(db)).toEqual(before);
    expect(db.query('SELECT body FROM notes').all()).toEqual([
      { body: 'draft' },
    ]);
    expect(db.query('SELECT handle FROM accounts').all()).toEqual([
      { handle: 'alice' },
    ]);
  } finally {
    db.close();
  }
});

test('a trigger on an owned table is read by name and refused', async () => {
  const { db, client } = openSqlite();
  try {
    await reconcileSqliteSchema(client, notesSlice);
    db.run('CREATE TRIGGER audit AFTER INSERT ON notes BEGIN SELECT 1; END');
    db.run('CREATE TABLE elsewhere (id TEXT PRIMARY KEY)');
    db.run('CREATE TRIGGER far AFTER INSERT ON elsewhere BEGIN SELECT 1; END');
    const catalog = await readSqliteCatalog(client, new Set(['notes']));
    expect(catalog.tables.get('notes')?.hazards).toEqual([
      { kind: 'trigger', name: 'audit' },
    ]);
    await expect(reconcileSqliteSchema(client, notesSlice)).rejects.toThrow(
      /notes\.audit: a trigger changes or rejects rows/
    );
  } finally {
    db.close();
  }
});
