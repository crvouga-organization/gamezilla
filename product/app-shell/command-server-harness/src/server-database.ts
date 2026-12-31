import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  dumpSqliteData,
  loadSqliteData,
} from '@platform/sql-client-shared/sqlite';
import type { SqlDataDump } from '@platform/sql-client-shared/types';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import type { Session } from '@platform/test-runtime-shared/runtime-types';

type Schema = Parameters<typeof reconcileSqliteSchema>[1];

export type ServerDatabases = {
  readonly open: (session: Session) => Promise<SqlClient>;
};

type Beginning = {
  readonly bytes: Uint8Array;
  readonly data: SqlDataDump;
};

async function prepare(
  schemas: readonly Schema[],
  furnish: (db: SqlClient) => Promise<void>
): Promise<Beginning> {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  for (const schema of schemas) await reconcileSqliteSchema(db, schema);
  await furnish(db);
  const beginning = {
    bytes: db.serializeBytes(),
    data: await dumpSqliteData(db),
  };
  await db.disconnect();
  return beginning;
}

async function openCopy(bytes: Uint8Array): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.openFromBytes(bytes);
  await db.connect();
  return db;
}

export function serverDatabases(
  schemas: readonly Schema[],
  furnish: (db: SqlClient) => Promise<void>
): ServerDatabases {
  const free: SqlClient[] = [];
  let prepared: Promise<Beginning> | null = null;
  return {
    open: async (session) => {
      prepared ??= prepare(schemas, furnish);
      const { bytes, data } = await prepared;
      const db = free.pop() ?? (await openCopy(bytes));
      session.onDispose(async () => {
        await loadSqliteData(db, data);
        free.push(db);
      });
      return db;
    },
  };
}
