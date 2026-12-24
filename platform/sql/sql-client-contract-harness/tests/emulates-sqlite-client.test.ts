import { afterEach, describe, expect, test } from 'bun:test';
import type { TableDef } from '@platform/db-schema-shared/define-table';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { raw } from '@platform/sql-shared/sql';
import { disconnectAll } from './harness-helpers';

const openClients: SqlClientImplEmulatesSqlite[] = [];

afterEach(async () => {
  await disconnectAll(openClients);
});

async function openMem(): Promise<SqlClientImplEmulatesSqlite> {
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  openClients.push(client);
  return client;
}

async function applyTables(
  client: SqlClient,
  tables: readonly TableDef[]
): Promise<void> {
  await reconcileSqliteSchema(client, registerTables(tables));
}

function registerIsolationTests(): void {
  test('instances are isolated', async () => {
    const alice = await openMem();
    const bob = await openMem();
    await applyTables(alice, [
      defineTable({ domain: 't', name: 't', columns: { name: 'text' } }),
    ]);
    await applyTables(bob, [
      defineTable({ domain: 't', name: 't', columns: { name: 'text' } }),
    ]);
    await alice.run(
      sql<void>`INSERT INTO t (id, name) VALUES (${'1'}, ${'alice'})`
    );
    await bob.run(
      sql<void>`INSERT INTO t (id, name) VALUES (${'1'}, ${'bob'})`
    );
    expect(
      await alice.query(
        raw<{ id: string; name: string }>('SELECT id, name FROM t')
      )
    ).toEqual([{ id: '1', name: 'alice' }]);
    expect(
      await bob.query(
        raw<{ id: string; name: string }>('SELECT id, name FROM t')
      )
    ).toEqual([{ id: '1', name: 'bob' }]);
  });

  test('disconnect then a new instance is empty', async () => {
    const first = SqlClientImplEmulatesSqlite.open();
    await first.connect();
    await applyTables(first, [
      defineTable({ domain: 't', name: 't', columns: {} }),
    ]);
    await first.run(sql<void>`INSERT INTO t (id) VALUES (${'1'})`);
    await first.disconnect();

    const second = await openMem();
    await applyTables(second, [
      defineTable({ domain: 't', name: 't', columns: {} }),
    ]);
    expect(await second.query(raw<{ id: string }>('SELECT id FROM t'))).toEqual(
      []
    );
  });
}

function registerTransactionAndSnapshotTests(): void {
  test('overlapping transactions serialize without nested BEGIN', async () => {
    const client = await openMem();
    await applyTables(client, [
      defineTable({ domain: 't', name: 't', columns: { n: 'integer' } }),
    ]);
    const held = Promise.withResolvers<void>();
    const first = client.transaction(async (tx) => {
      await tx.run(sql<void>`INSERT INTO t (id, n) VALUES (${'1'}, ${1})`);
      await held.promise;
    });
    const second = client.transaction(async (tx) => {
      await tx.run(sql<void>`INSERT INTO t (id, n) VALUES (${'2'}, ${2})`);
    });
    held.resolve();
    await Promise.all([first, second]);
    const rows = await client.query(
      raw<{ id: string }>('SELECT id FROM t ORDER BY id')
    );
    expect(rows.map((row) => row.id)).toEqual(['1', '2']);
  });

  test('snapshot round-trips rows and user_version', async () => {
    const source = await openMem();
    await applyTables(source, [
      defineTable({ domain: 't', name: 't', columns: {} }),
    ]);
    await source.run(sql<void>`INSERT INTO t (id) VALUES (${'7'})`);
    await source.run(raw('PRAGMA user_version = 42'));
    const bytes = source.exportDatabaseBytes();

    const dest = await openMem();
    dest.importDatabaseBytes(bytes);
    const envelope = new TextDecoder().decode(dest.exportDatabaseBytes());
    expect(envelope).toContain('"kind":"emulates-sqlite"');
    const legacy = envelope.replace('emulates-sqlite', 'legacy-sqlite');
    dest.importDatabaseBytes(new TextEncoder().encode(legacy));
    expect(await dest.query(raw<{ id: string }>('SELECT id FROM t'))).toEqual([
      { id: '7' },
    ]);
    expect(
      await dest.query(raw<{ user_version: number }>('PRAGMA user_version'))
    ).toEqual([{ user_version: 42 }]);
  });
}

describe('SqlClientImplEmulatesSqlite lifecycle', () => {
  registerIsolationTests();
  registerTransactionAndSnapshotTests();
});
