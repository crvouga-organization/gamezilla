import { Database, type SQLQueryBindings } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { createRecordingSqlClient } from '@platform/db-schema-shared/fake-sql-client';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { type Sql, type Value } from '@platform/sql-shared/sql';

import {
  type MigrationFixture,
  rolledUpgrade,
  seed,
  verifyRestored,
} from './checkpoint-fixture';

type Replica = MigrationFixture & {
  exportBytes(): Uint8Array;
  restore(bytes: Uint8Array): void;
};

function scalar(value: Value): SQLQueryBindings {
  if (value === null || typeof value === 'string' || typeof value === 'number')
    return value;
  throw new Error('Invalid binding in replay fixture');
}

function nativeSqlite(): Replica {
  let db = new Database(':memory:');
  const client: SqlClient = createRecordingSqlClient({
    async query<T extends Record<string, unknown>>(q: Sql<T>) {
      return db
        .query<T, SQLQueryBindings[]>(q.sql)
        .all(...q.values.map(scalar));
    },
    async run(q) {
      const result = db
        .query<unknown, SQLQueryBindings[]>(q.sql)
        .run(...q.values.map(scalar));
      return {
        changes: result.changes,
        lastInsertRowid: Number(result.lastInsertRowid),
      };
    },
    async transaction(fn) {
      db.run('BEGIN');
      try {
        const result = await fn(client);
        db.run('COMMIT');
        return result;
      } catch (error) {
        db.run('ROLLBACK');
        throw error;
      }
    },
    async disconnect() {
      db.close();
    },
  });
  return {
    dialect: 'sqlite',
    client,
    reconcile: (schema) => sqlite(schema, client).reconcile(),
    exportBytes: () => db.serialize(),
    restore(bytes) {
      const next = Database.deserialize(bytes);
      db.close();
      db = next;
    },
  };
}

function emulatedSqlite(): Replica {
  const client = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  return {
    dialect: 'sqlite',
    client,
    reconcile: (schema) => sqlite(schema, client).reconcile(),
    exportBytes: () => client.exportDatabaseBytes(),
    restore: (bytes) => client.importDatabaseBytes(bytes),
  };
}

function emulatedPostgres(): Replica {
  const client = SqlClientImplEmulatesPostgres.open({
    seed: 1,
    installSqliteCompat: false,
  });
  return {
    dialect: 'postgres',
    client,
    reconcile: (schema) => postgres(schema, client).reconcile(),
    exportBytes: () => client.exportDatabaseBytes(),
    restore: (bytes) => client.importDatabaseBytes(bytes),
  };
}

for (const open of [nativeSqlite, emulatedSqlite, emulatedPostgres]) {
  test(open.name +
    ' preserves wide scores, NULLs and unique receipts across backup, rolling upgrade and restore', async () => {
    const replica = open();
    await replica.client.connect();
    try {
      await seed(replica);
      const legacy = replica.exportBytes();
      const upgraded = await rolledUpgrade(replica);
      const latest = replica.exportBytes();
      await replica.client.run(sql`DELETE FROM rounds`);
      replica.restore(legacy);
      expect(await rolledUpgrade(replica)).toEqual(upgraded);
      replica.restore(latest);
      await verifyRestored(replica, upgraded);
    } finally {
      await replica.client.disconnect();
    }
  }, 15000);
}
