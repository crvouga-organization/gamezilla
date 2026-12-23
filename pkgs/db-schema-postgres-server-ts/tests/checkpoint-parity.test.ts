import { Database, type SQLQueryBindings } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { postgres } from '@pkgs/db-schema-postgres-shared-ts/driver';
import { createRecordingSqlClient } from '@pkgs/db-schema-root-shared-ts/fake-sql-client';
import { sqlite } from '@pkgs/db-schema-sqlite-shared-ts/driver';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql, { type Sql, type Value } from '@pkgs/sql-root-shared-ts/sql';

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
    query<T extends Record<string, unknown>>(q: Sql<T>) {
      return Promise.resolve(
        db.query<T, SQLQueryBindings[]>(q.sql).all(...q.values.map(scalar))
      );
    },
    run(q) {
      const result = db
        .query<unknown, SQLQueryBindings[]>(q.sql)
        .run(...q.values.map(scalar));
      return Promise.resolve({
        changes: result.changes,
        lastInsertRowid: Number(result.lastInsertRowid),
      });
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
    disconnect() {
      return new Promise<void>((resolve) => {
        db.close();

        resolve();
      });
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
