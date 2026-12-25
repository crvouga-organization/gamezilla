import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { isPostgresSqlClient } from './harness-helpers';

type Backend = {
  readonly name: string;
  readonly client: SqlClient;
  close(): Promise<void>;
};

const notesSchema = registerTables([
  defineTable({
    domain: 'notes',
    name: 'notes',
    columns: { body: 'text' },
  }),
]);

function postgresDbScope(client: SqlClient): PostgresSqlClient['dbScope'] {
  return isPostgresSqlClient(client)
    ? client.dbScope
    : createPostgresDbScope('public');
}

async function applyNotesSchema(
  client: SqlClient,
  dialect: 'sqlite' | 'postgres'
): Promise<void> {
  if (dialect === 'postgres') {
    await reconcilePostgresSchema(
      client,
      notesSchema,
      postgresDbScope(client),
      {
        skipAdvisoryLock: true,
      }
    );
    return;
  }
  await reconcileSqliteSchema(client, notesSchema);
}

async function openEmulatesSqlite(): Promise<Backend> {
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  return {
    name: 'emulates-sqlite',
    client,
    close: () => client.disconnect(),
  };
}

async function openEmulatesPostgres(): Promise<Backend> {
  const client = SqlClientImplEmulatesPostgres.open({
    seed: 1,
    dbScope: createPostgresDbScope('public'),
  });
  await client.connect();
  return {
    name: 'emulates-postgres',
    client,
    close: () => client.disconnect(),
  };
}

describe('portable SQL corpus', () => {
  const backends: Backend[] = [];

  beforeAll(async () => {
    backends.push(await openEmulatesSqlite(), await openEmulatesPostgres());
  });

  afterAll(async () => {
    for (const b of backends) await b.close();
  });

  test('insert/select/soft-delete timestamps agree', async () => {
    const [sqlite, pg] = backends;
    if (!sqlite || !pg) {
      throw new Error('backends not opened');
    }

    for (const b of backends) {
      await applyNotesSchema(
        b.client,
        b.name === 'emulates-postgres' ? 'postgres' : 'sqlite'
      );
      await b.client.run(sql`
        INSERT INTO notes (id, body, deleted_at) VALUES (${'n1'}, ${'hello'}, ${null})
      `);
    }

    const sqliteRows = await sqlite.client.query(
      sql<{ id: string; body: string }>`
        SELECT id, body FROM notes WHERE deleted_at IS NULL ORDER BY id
      `
    );
    const pgRows = await pg.client.query(
      sql<{ id: string; body: string }>`
        SELECT id, body FROM notes WHERE deleted_at IS NULL ORDER BY id
      `
    );
    expect(pgRows).toEqual(sqliteRows);
  });

  test('emulates-postgres int8 rows coerce bigint to number', async () => {
    const pg = backends.find((b) => b.name === 'emulates-postgres');
    if (pg === undefined) throw new Error('emulates-postgres backend missing');
    const rows = await pg.client.query<{ n: number }>(sql`
      SELECT 42::int8 AS n
    `);
    expect(rows[0]?.n).toBe(42);
    expect(typeof rows[0]?.n).toBe('number');
    expect(() => JSON.stringify(rows)).not.toThrow();
    expect(Math.max(0, present(rows[0], 'rows[0]').n)).toBe(42);
  });
});
