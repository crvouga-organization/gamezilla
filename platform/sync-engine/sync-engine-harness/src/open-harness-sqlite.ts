import { Database } from 'bun:sqlite';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';

import type { LocalDomainSchema } from '@platform/sync-engine-client/local-schema-migrate';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createSerialSqlClient } from './serial-sql';

export type HarnessSqliteBundle = {
  readonly sqlClient: SqlClient;
  close(): Promise<void>;
};

export async function openHarnessSqliteServer(
  domain: LocalDomainSchema
): Promise<HarnessSqliteBundle> {
  const raw = new Database(':memory:');
  const base = new SqlClientImplBunSqlite(raw);
  await base.connect();
  const sqlClient = createSerialSqlClient(base);
  await reconcileSqliteSchema(sqlClient, syncEngineServerSchema);
  await reconcileSqliteSchema(sqlClient, domain.domainSchema);
  return {
    sqlClient,
    close: async () => {
      await sqlClient.disconnect();
    },
  };
}
