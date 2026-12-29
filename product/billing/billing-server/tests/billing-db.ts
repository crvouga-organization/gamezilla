import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { PERMISSIONS_TABLES } from '@product/permissions-shared/tables';
import { clientConfigFixture } from './client-config-fixture';

export async function openBillingDb(): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...AUTH_TABLES,
      ...BILLING_TABLES,
      ...PERMISSIONS_TABLES,
      ...OUTBOX_TABLES,
      clientConfigFixture,
    ])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  return db;
}

const SEEDED_AT = '2026-01-01T00:00:00.000Z';

export async function offerBilling(
  db: SqlClient,
  offered: boolean
): Promise<void> {
  await db.run(sql`
    INSERT INTO client_config (id, value, created_at, updated_at, deleted_at)
    VALUES (${ClientConfigKey.billingEnabled}, ${JSON.stringify(offered)},
      ${SEEDED_AT}, ${SEEDED_AT}, ${null})
    ON CONFLICT (id) DO UPDATE SET value = excluded.value
  `);
}

export type DbScope = {
  readonly open: () => Promise<SqlClient>;
  readonly closeAll: () => Promise<void>;
};

export function dbScope(): DbScope {
  const opened: SqlClient[] = [];
  return {
    open: async () => {
      const db = await openBillingDb();
      opened.push(db);
      return db;
    },
    closeAll: async () => {
      for (const db of opened.splice(0)) await db.disconnect();
    },
  };
}
