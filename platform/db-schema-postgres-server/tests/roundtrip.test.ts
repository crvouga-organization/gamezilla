import { describe, expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { readPostgresCatalog } from '@platform/db-schema-postgres-shared/catalog';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { planClient } from '@platform/db-schema-shared/plan-client';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { readSqliteCatalog } from '@platform/db-schema-sqlite-shared/catalog';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import { raw } from '@platform/sql-shared/sql';

describe('db-schema roundtrip PBT pins', () => {
  test('sqlite: apply then re-plan is empty', async () => {
    const { SqlClientImplEmulatesSqlite } = await import(
      '@platform/sql-client-sqlite-shared/impl-emulates-sqlite'
    );
    const client = SqlClientImplEmulatesSqlite.open();
    await client.connect();
    try {
      const schema = registerTables([
        defineTable({
          domain: 'notes',
          name: 'notes',
          columns: { body: 'text', slug: 'text' },
          indexes: ['slug'],
        }),
      ]);
      await sqlite(schema, client).reconcile();
      const catalog = await readSqliteCatalog(client);
      const plan = planClient(schema._declared, catalog);
      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.operations.length).toBe(0);
    } finally {
      await client.disconnect();
    }
  });

  test('postgres: apply then re-plan is empty', async () => {
    const harness = await createEmulatesPostgresTestClient('roundtrip');
    try {
      const schema = registerTables([
        defineTable({
          domain: 'notes',
          name: 'notes',
          columns: { body: 'text', slug: 'text' },
          indexes: ['slug'],
        }),
      ]);
      await postgres(schema, harness.sqlClient, {
        skipAdvisoryLock: true,
      }).reconcile();
      const catalog = await readPostgresCatalog(
        harness.sqlClient,
        schema._declared
      );
      const plan = await import(
        '@platform/db-schema-shared/plan-server'
      ).then((m) => m.planServer(schema._declared, catalog));
      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.operations.length).toBe(0);
    } finally {
      await harness.close();
    }
  });
});

async function sqliteRebuildPreservesRowIdsAndLiveColumns(): Promise<void> {
  const { SqlClientImplEmulatesSqlite } = await import(
    '@platform/sql-client-sqlite-shared/impl-emulates-sqlite'
  );
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  try {
    const v1 = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { body: 'text', extra: 'text' },
        indexes: ['body'],
      }),
    ]);
    await sqlite(v1, client).reconcile();
    await client.run(
      raw(`INSERT INTO notes (id, body, extra) VALUES ('a', 'hello', 'x')`)
    );
    const v2 = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { body: 'text' },
        indexes: ['body'],
        retiredColumns: [{ name: 'extra', type: 'text', note: 'unused' }],
      }),
    ]);
    await sqlite(v2, client).reconcile();
    const rows = await client.query<{ id: string; body: string }>(
      raw(`SELECT id, body FROM notes ORDER BY id`)
    );
    expect(rows).toEqual([{ id: 'a', body: 'hello' }]);
    const catalog = await readSqliteCatalog(client);
    expect(catalog.indexes.some((ix) => ix.name.startsWith('ix_'))).toBe(true);
  } finally {
    await client.disconnect();
  }
}

async function renamedFromCopiesValuesWithoutDataLoss(): Promise<void> {
  const { SqlClientImplEmulatesSqlite } = await import(
    '@platform/sql-client-sqlite-shared/impl-emulates-sqlite'
  );
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  try {
    const v1 = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: { name: 'text' },
      }),
    ]);
    await sqlite(v1, client).reconcile();
    await client.run(raw(`INSERT INTO notes (id, name) VALUES ('1', 'alice')`));
    const v2 = registerTables([
      defineTable({
        domain: 'notes',
        name: 'notes',
        columns: {
          display_name: { type: 'text', renamedFrom: 'name' },
        },
        retiredColumns: [{ name: 'name', type: 'text', note: 'renamed' }],
      }),
    ]);
    await sqlite(v2, client).reconcile();
    const rows = await client.query<{ display_name: string }>(
      raw(`SELECT display_name FROM notes WHERE id = '1'`)
    );
    expect(rows[0]?.display_name).toBe('alice');
  } finally {
    await client.disconnect();
  }
}

describe('db-schema data-loss pins', () => {
  test('sqlite rebuild preserves row ids and live columns', () =>
    sqliteRebuildPreservesRowIdsAndLiveColumns());

  test('renamedFrom copies values without data loss', () =>
    renamedFromCopiesValuesWithoutDataLoss());
});
