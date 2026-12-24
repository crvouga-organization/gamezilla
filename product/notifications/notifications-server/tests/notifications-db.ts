import { NOTIFICATIONS_TABLES } from '@product/notifications-shared/tables';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';

export async function openNotificationsDb(): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(db, registerTables([...NOTIFICATIONS_TABLES]));
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  return db;
}
