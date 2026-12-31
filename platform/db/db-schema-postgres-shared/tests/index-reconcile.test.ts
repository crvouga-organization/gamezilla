import { Database, type SQLQueryBindings } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { readPostgresCatalogForTables } from '@platform/db-schema-postgres-shared/catalog';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { isLockTimeoutError } from '@platform/db-schema-postgres-shared/locked-table-phase';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { createRecordingPostgresClient } from '@platform/db-schema-shared/fake-sql-client';
import {
  fingerprintForIndexDef,
  indexFingerprintName,
} from '@platform/db-schema-shared/index-fingerprint';
import { planServer } from '@platform/db-schema-shared/plan-server';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type {
  IntrospectedCatalog,
  IntrospectedTable,
} from '@platform/db-schema-shared/types';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { Sql, Value } from '@platform/sql-shared/sql';
import {
  notesCatalogRows,
  notesDatabase,
  scriptedRows,
} from './notes-database';

const notesTable: IntrospectedTable = {
  name: 'notes',
  columns: [
    ['id', 'text'],
    ['created_at', 'timestamptz'],
    ['updated_at', 'timestamptz'],
    ['deleted_at', 'timestamptz'],
    ['body', 'text'],
    ['slug', 'text'],
  ].map(([name, physical]) => ({
    name: present(name, 'name'),
    type: physical === 'timestamptz' ? 'timestamp' : 'text',
    physical: present(physical, 'physical'),
    nullable: name !== 'id',
    isPrimaryKey: name === 'id',
  })),
};

function declaredNotes() {
  return registerTables([
    defineTable({
      domain: 'notes',
      name: 'notes',
      columns: { body: 'text', slug: 'text' },
      indexes: ['body'],
    }),
  ])._declared;
}

describe('postgres index-only planner', () => {
  test('creates what is missing, rebuilds an invalid build, and never drops a valid index', () => {
    const declaredIndex = fingerprintForIndexDef(['notes', 'body'], false);
    const retainedIndex = indexFingerprintName('notes', ['slug'], false);
    const catalog: IntrospectedCatalog = {
      tables: new Map([['notes', notesTable]]),
      indexes: [
        { name: retainedIndex, table: 'notes', columns: ['slug'] },
        {
          name: declaredIndex,
          table: 'notes',
          columns: ['body'],
          invalid: true,
        },
      ],
      allTableNames: new Set(['notes']),
    };

    const plan = planServer(declaredNotes(), catalog, { operations: 'index' });
    if (!plan.ok) throw new Error('expected an index plan');
    expect(
      plan.operations.map((o) => `${o.kind}:${'name' in o ? o.name : ''}`)
    ).toEqual([
      `drop_invalid_index:${declaredIndex}`,
      `create_index:${declaredIndex}`,
    ]);
  });

  test('a valid index the running build does not declare is left alone', () => {
    // regression: db-schema-older-build-drops-newer-index
    const newerBuildIndex = indexFingerprintName('notes', ['slug'], false);
    const catalog: IntrospectedCatalog = {
      tables: new Map([['notes', notesTable]]),
      indexes: [
        {
          name: fingerprintForIndexDef(['notes', 'body'], false),
          table: 'notes',
          columns: ['body'],
        },
        { name: newerBuildIndex, table: 'notes', columns: ['slug'] },
        {
          name: indexFingerprintName('notes', ['slug', 'body'], true),
          table: 'notes',
          columns: ['slug', 'body'],
        },
      ],
      allTableNames: new Set(['notes']),
    };

    const plan = planServer(declaredNotes(), catalog);
    if (!plan.ok) throw new Error('expected a plan');
    expect(plan.operations).toEqual([]);
  });

  test('the index phase refuses to run before the table phase', () => {
    const catalog: IntrospectedCatalog = {
      tables: new Map(),
      indexes: [],
      allTableNames: new Set(),
    };
    const plan = planServer(declaredNotes(), catalog, { operations: 'index' });
    expect(plan.ok).toBe(false);
  });
});

const existingNotes: IntrospectedCatalog = {
  tables: new Map([['notes', notesTable]]),
  indexes: [],
  allTableNames: new Set(['notes']),
};

test('standalone reconciliation acquires the transaction lock and builds a missing index concurrently', async () => {
  const schema = registerTables([
    defineTable({
      domain: 'notes',
      name: 'notes',
      columns: { body: 'text', slug: 'text' },
      indexes: ['body'],
    }),
  ]);
  const { client } = notesDatabase({});
  await postgres(schema, client, {
    preloadedCatalog: existingNotes,
  }).reconcile();
  const queries = client.runCalls.map((call) => call.sql);
  expect(
    queries.filter((query) => query.includes('pg_advisory_xact_lock'))
  ).toHaveLength(1);
  expect(queries.at(-1)).toContain('CREATE INDEX CONCURRENTLY IF NOT EXISTS');
  expect(queries.at(-1)).toContain('ON notes (body)');
});

function scalar(value: Value): SQLQueryBindings {
  if (typeof value === 'string' || typeof value === 'number') return value;
  throw new Error('Unexpected SQL binding');
}

function legacyNotes(db: Database) {
  db.run('CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT, slug TEXT)');
  db.run(
    "INSERT INTO notes VALUES ('a',NULL,'first'), ('b','draft','second'), ('c','old','third')"
  );
  return createRecordingPostgresClient(createPostgresDbScope('public'), {
    async query<T extends Record<string, unknown>>(q: Sql<T>) {
      const catalog = notesCatalogRows(q.sql, [['copied', 'text']]);
      if (catalog !== null) return scriptedRows<T>(catalog);
      return db
        .query<T, SQLQueryBindings[]>(q.sql.replace('::int', ''))
        .all(...q.values.map(scalar));
    },
    async run(q) {
      if (!/^(ALTER TABLE|UPDATE)/.test(q.sql))
        return { changes: 0, lastInsertRowid: 0 };
      const result = db
        .query<unknown, SQLQueryBindings[]>(q.sql)
        .run(...q.values.map(scalar));
      return {
        changes: result.changes,
        lastInsertRowid: Number(result.lastInsertRowid),
      };
    },
  });
}

test('a locked computed rewrite advances past a NULL source and updates only the selected key range', async () => {
  const db = new Database(':memory:');
  try {
    const client = legacyNotes(db);
    const schema = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: {
          body: 'text',
          slug: 'text',
          copied: { type: 'text', backfill: { from: 'body' } },
        },
      }),
    ]);
    await postgres(schema, client, {
      preloadedCatalog: existingNotes,
      indexPhase: 'skip',
    }).reconcile();
    const writes = client.calls.filter((call) => call.sql.startsWith('UPDATE'));
    expect(writes).toHaveLength(1);
    expect(writes[0]?.values).toEqual(['a', 'c']);
    expect(writes[0]?.sql).toContain('AND copied IS NULL');
    expect(
      client.calls.findLast((call) => call.sql.startsWith('SELECT id FROM'))
        ?.values
    ).toEqual(['c', 1000]);
    expect(db.query('SELECT id,copied FROM notes ORDER BY id').all()).toEqual([
      { id: 'a', copied: null },
      { id: 'b', copied: 'draft' },
      { id: 'c', copied: 'old' },
    ]);
  } finally {
    db.close();
  }
});

const CATALOG_INDEX_FIXTURES = [
  ['full_key', 1, 1, 'btree', 0, 2, 2, '["slug","body"]', 0],
  ['partial_key', 1, 1, 'btree', 1, 2, 2, '["slug","body"]', 0],
  ['interrupted', 1, 0, 'btree', 0, 2, 2, '["slug","body"]', 0],
  ['ordinary', 0, 1, 'btree', 0, 2, 2, '["slug","body"]', 0],
  ['empty_cols', 0, 1, 'btree', 0, 0, 0, null, 0],
] as const;

function createCatalogIndexFixtureDb(): Database {
  const db = new Database(':memory:');
  db.run(
    'CREATE TABLE pg_index_fixture (indexname TEXT, tablename TEXT, indisunique INTEGER, indisvalid INTEGER, access_method TEXT, has_predicate INTEGER, indnkeyatts INTEGER, indnatts INTEGER, key_columns TEXT, has_expr INTEGER)'
  );
  for (const row of CATALOG_INDEX_FIXTURES) {
    db.run(
      "INSERT INTO pg_index_fixture VALUES (?, 'notes', ?, ?, ?, ?, ?, ?, ?, ?)",
      [...row]
    );
  }
  return db;
}

test('catalog distinguishes a valid full unique index from a partial, interrupted or nonunique build without querying information_schema or pg_indexes', async () => {
  const db = createCatalogIndexFixtureDb();
  try {
    const client = createRecordingPostgresClient(
      createPostgresDbScope('public'),
      {
        async query<T extends Record<string, unknown>>(q: Sql<T>) {
          if (q.sql.includes('FROM pg_index i')) {
            return db.query<T, []>('SELECT * FROM pg_index_fixture').all();
          }
          return [];
        },
      }
    );
    const emptyCatalog = await readPostgresCatalogForTables(client, []);
    expect(emptyCatalog.tables.size).toBe(0);
    expect(emptyCatalog.indexes).toEqual([]);
    const catalog = await readPostgresCatalogForTables(client, ['notes']);
    expect(
      client.calls.filter((call) =>
        /\b(information_schema|pg_indexes)\b/i.test(call.sql)
      )
    ).toEqual([]);
    expect(
      client.calls.some((call) => /FROM pg_attribute\b/i.test(call.sql))
    ).toBe(true);
    expect(
      client.calls.some((call) => /JOIN pg_constraint\b/i.test(call.sql))
    ).toBe(true);
    expect(
      client.calls.some((call) => /FROM pg_index i\b/i.test(call.sql))
    ).toBe(true);
    expect(
      catalog.indexes.map((ix) => [
        ix.name,
        ix.fullUniqueKey,
        ix.invalid ?? false,
        ix.columns.join(','),
      ])
    ).toEqual([
      ['full_key', true, false, 'slug,body'],
      ['partial_key', false, false, 'slug,body'],
      ['interrupted', true, true, 'slug,body'],
      ['ordinary', false, false, 'slug,body'],
      ['empty_cols', false, false, ''],
    ]);
  } finally {
    db.close();
  }
});

function expandedNotesSchema() {
  return registerTables([
    defineTable({
      name: 'notes',
      domain: 'notes',
      columns: {
        body: 'text',
        slug: 'text',
        pinned: { type: 'boolean', backfill: { sql: 'FALSE' } },
      },
    }),
  ]);
}

test('a lock retry reenters the transaction and adds a constant without rewriting live rows', async () => {
  const scope = createPostgresDbScope('public');
  let locks = 0;
  const client = createRecordingPostgresClient(scope, {
    async query<T extends Record<string, unknown>>(q: Sql<T>) {
      return scriptedRows<T>(
        notesCatalogRows(q.sql, [['pinned', 'bool']]) ?? []
      );
    },
    async run(q) {
      if (q.sql.includes('pg_advisory_xact_lock') && ++locks === 1)
        throw Object.assign(new Error('busy'), { code: '55P03' });
      return { changes: 0, lastInsertRowid: 0 };
    },
  });
  await reconcilePostgresSchema(client, expandedNotesSchema(), scope, {
    preloadedCatalog: existingNotes,
    indexPhase: 'skip',
  });
  const calls = client.runCalls.map((call) => call.sql);
  expect(locks).toBe(2);
  expect(
    calls.filter((sql) => sql.includes('SET LOCAL lock_timeout'))
  ).toHaveLength(2);
  expect(calls.filter((sql) => /^(ALTER|UPDATE)/.test(sql))).toEqual([
    'ALTER TABLE notes ADD COLUMN pinned boolean DEFAULT FALSE',
    'ALTER TABLE notes ALTER COLUMN pinned DROP DEFAULT',
  ]);
});

test('a structured non-lock failure takes precedence over a misleading lock timeout message', async () => {
  const failure = Object.assign(
    new Error('not authorized to change lock timeout'),
    { code: '42501' }
  );
  const client = createRecordingPostgresClient(
    createPostgresDbScope('public'),
    {
      async run() {
        throw failure;
      },
    }
  );
  await expect(
    postgres(expandedNotesSchema(), client, {
      preloadedCatalog: existingNotes,
    }).reconcile()
  ).rejects.toBe(failure);
  expect(client.runCalls).toHaveLength(1);
});

test('sustained lock contention stops after five transactions without DDL', async () => {
  const client = createRecordingPostgresClient(
    createPostgresDbScope('public'),
    {
      async run() {
        throw new Error('could not obtain lock');
      },
    }
  );
  await expect(
    postgres(expandedNotesSchema(), client, {
      preloadedCatalog: existingNotes,
    }).reconcile()
  ).rejects.toThrow(/gave up after 5 lock timeouts/);
  expect(client.runCalls).toHaveLength(5);
  expect(
    client.runCalls.every((q) => q.sql.startsWith('SET TRANSACTION'))
  ).toBe(true);
});

test('the public index phase rejects a missing table before issuing index DDL', async () => {
  const scope = createPostgresDbScope('public');
  const client = createRecordingPostgresClient(scope);
  await expect(
    reconcilePostgresSchema(client, expandedNotesSchema(), scope, {
      indexPhase: 'only',
      preloadedCatalog: {
        tables: new Map(),
        indexes: [],
        allTableNames: new Set(),
      },
    })
  ).rejects.toThrow(/reconcile drift:[\s\S]*notes/);
  expect(client.calls).toEqual([]);
});

test('structured SQL states survive generic driver wrappers', () => {
  expect(
    isLockTimeoutError({ code: 'ERR_POSTGRES_SERVER_ERROR', errno: '55P03' })
  ).toBe(true);
  expect(isLockTimeoutError({ sqlState: '55P03' })).toBe(true);
  expect(
    isLockTimeoutError(
      Object.assign(new Error('could not obtain lock'), { sqlstate: '40001' })
    )
  ).toBe(false);
  expect(isLockTimeoutError('lock timeout')).toBe(true);
});
