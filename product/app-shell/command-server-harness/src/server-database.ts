import { DECLARED_SCHEMAS } from '@libs/runtime-server-ts/reconcile-declared-schemas';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  dumpSqliteData,
  loadSqliteData,
} from '@pkgs/sql-client-root-shared-ts/sqlite';
import type { SqlDataDump } from '@pkgs/sql-client-root-shared-ts/types';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';

export type ServerDatabases = {
  readonly open: (session: Session) => Promise<SqlClient>;
};

type Beginning = {
  readonly bytes: Uint8Array;
  readonly data: SqlDataDump;
};

async function prepare(
  furnish: (db: SqlClient) => Promise<void>
): Promise<Beginning> {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  for (const schema of DECLARED_SCHEMAS)
    await reconcileSqliteSchema(db, schema);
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
  furnish: (db: SqlClient) => Promise<void>
): ServerDatabases {
  const free: SqlClient[] = [];
  let prepared: Promise<Beginning> | null = null;
  return {
    open: async (session) => {
      prepared ??= prepare(furnish);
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
