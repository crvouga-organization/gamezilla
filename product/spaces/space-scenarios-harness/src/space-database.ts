import { registerTables } from '@platform/db-schema-shared/register-tables';
import sql from '@platform/sql-shared/sql';
import type { HarnessSqliteBundle } from '@platform/sync-engine-harness/open-harness-sqlite';
import { openHarnessSqliteServer } from '@platform/sync-engine-harness/open-harness-sqlite';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { uniqueTables } from '@product/permissions-shared/world';
import { SPACE_TABLES } from '@product/spaces-harness/space-decision-world';

export type SpaceDatabase = HarnessSqliteBundle['sqlClient'];

const SCHEMA = registerTables(uniqueTables(SPACE_TABLES));

export async function openSpaceDatabase(
  session: Session
): Promise<SpaceDatabase> {
  const { sqlClient, close } = await openHarnessSqliteServer({
    domainSchema: SCHEMA,
    cacheTableNames: [],
  });
  session.onDispose(close);
  await sqlClient.run(
    sql`CREATE TABLE auth_account_devices (user_id TEXT, device_id TEXT)`
  );
  return sqlClient;
}
