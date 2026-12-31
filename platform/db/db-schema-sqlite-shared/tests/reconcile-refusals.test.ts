import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import { assertClientSqlAllowed } from '@platform/db-schema-sqlite-shared/emit';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { raw } from '@platform/sql-shared/sql';

function notes(columns: Record<string, 'text'>) {
  return registerTables([
    defineTable({ domain: 'notes', name: 'notes', columns }),
  ]);
}

async function open(): Promise<SqlClient> {
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  return client;
}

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

test('a column the engine never added stops the reconcile from committing', async () => {
  const client = await open();
  try {
    await sqlite(notes({ body: 'text' }), client).reconcile();
    await expect(
      sqlite(
        notes({ body: 'text', title: 'text' }),
        losing(client, /ADD COLUMN title/)
      ).reconcile()
    ).rejects.toThrow(
      'refused to commit: the database still needs add_column on notes'
    );
    await sqlite(notes({ body: 'text', title: 'text' }), client).reconcile();
    expect(
      await client.query(
        raw<{ title: string | null }>('SELECT title FROM notes')
      )
    ).toEqual([]);
  } finally {
    await client.disconnect();
  }
});

test('a statement outside the shapes reconcile writes is refused', () => {
  expect(() =>
    assertClientSqlAllowed('ALTER TABLE notes ADD COLUMN title TEXT')
  ).not.toThrow();
  expect(() => assertClientSqlAllowed('DROP TABLE notes')).toThrow(
    'outside the reconcile statement shapes'
  );
});
