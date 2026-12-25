import { expect, test } from 'bun:test';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { indexFingerprintName } from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { restoreSqliteUniqueIndexes } from '@pkgs/db-schema-sqlite-shared-ts/driver';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { ident } from '@pkgs/sql-root-shared-ts/sql';

test('reconciling a second slice preserves the first slice unique indexes', async () => {
  // regression: sqlite-reconcile-foreign-index
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    const first = defineTable({
      domain: 'first',
      name: 'first_entries',
      columns: { reference: 'text' },
      uniqueIndexes: ['reference'],
    });
    const second = defineTable({
      domain: 'second',
      name: 'second_entries',
      columns: { reference: 'text' },
      uniqueIndexes: ['reference'],
    });
    await reconcileSqliteSchema(db, registerTables([first]));
    await db.run(
      sql`INSERT INTO first_entries (id, reference) VALUES (${'one'}, ${'invoice-alice'})`
    );
    await reconcileSqliteSchema(db, registerTables([second]));
    await expect(
      db.run(
        sql`INSERT INTO first_entries (id, reference) VALUES (${'duplicate'}, ${'invoice-alice'})`
      )
    ).rejects.toThrow('UNIQUE constraint failed');
    await db.run(
      sql`INSERT INTO first_entries (id, reference) VALUES (${'two'}, ${'invoice-bob'}) ON CONFLICT (reference) DO NOTHING`
    );
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM first_entries ORDER BY id`
      )
    ).toEqual([{ id: 'one' }, { id: 'two' }]);
  } finally {
    await db.disconnect();
  }
});

test('repair rolls back all deduplication if any key has conflicting durable payloads', async () => {
  type ChunkRow = { id: string; legacy_state: string | null };
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  try {
    const schema = registerTables(
      ['deliveries', 'staged_chunks'].map((name) =>
        defineTable({
          domain: name,
          name,
          columns: { reference: 'text', payload: 'text' },
          uniqueIndexes: ['reference'],
        })
      )
    );
    await reconcileSqliteSchema(db, schema);
    for (const table of ['deliveries', 'staged_chunks']) {
      const key = ident(indexFingerprintName(table, ['reference'], true));
      await db.run(sql`DROP INDEX ${key}`);
      await db.run(
        sql`INSERT INTO ${ident(table)} (id, reference, payload) VALUES ('a', 'task', 'same'), ('b', 'task', 'same')`
      );
    }
    await db.run(sql`ALTER TABLE staged_chunks ADD COLUMN legacy_state TEXT`);
    await db.run(
      sql`UPDATE staged_chunks SET legacy_state = 'unsent' WHERE id = 'a'`
    );
    await expect(restoreSqliteUniqueIndexes(db, [schema])).rejects.toThrow(
      'UNIQUE constraint failed'
    );
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM deliveries ORDER BY id`)
    ).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(
      await db.query(
        sql<ChunkRow>`SELECT id, legacy_state FROM staged_chunks ORDER BY id`
      )
    ).toEqual([
      { id: 'a', legacy_state: 'unsent' },
      { id: 'b', legacy_state: null },
    ]);
    await db.run(
      sql`UPDATE staged_chunks SET legacy_state = 'unsent' WHERE id = 'b'`
    );
    await restoreSqliteUniqueIndexes(db, [schema]);
    await reconcileSqliteSchema(db, schema);
    expect(
      await db.query(sql<ChunkRow>`SELECT id, legacy_state FROM staged_chunks`)
    ).toEqual([{ id: 'b', legacy_state: 'unsent' }]);
  } finally {
    await db.disconnect();
  }
});

test('a partial unique key cannot protect every row, even with the declared index name', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    const schema = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { body: 'text' },
        uniqueIndexes: ['body'],
      }),
    ]);
    await reconcileSqliteSchema(db, schema);
    await reconcileSqliteSchema(db, schema);
    const key = ident(indexFingerprintName('notes', ['body'], true));
    await db.run(sql`DROP INDEX ${key}`);
    await db.run(
      sql`CREATE UNIQUE INDEX ${key} ON notes (body) WHERE deleted_at IS NULL`
    );
    await db.run(
      sql`INSERT INTO notes (id, body, deleted_at) VALUES ('a', 'same', '2025-01-01'), ('b', 'same', NULL)`
    );
    await expect(reconcileSqliteSchema(db, schema)).rejects.toThrow(
      'unique index is missing or invalid'
    );
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM notes ORDER BY id`)
    ).toEqual([{ id: 'a' }, { id: 'b' }]);
  } finally {
    await db.disconnect();
  }
});
