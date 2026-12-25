import { uniqueTables } from '@libs/permissions-shared-ts/world';
import { SPACE_TABLES } from '@libs/spaces-harness-ts/space-decision-world';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { HarnessSqliteBundle } from '@pkgs/sync-engine-harness-ts/open-harness-sqlite';
import { openHarnessSqliteServer } from '@pkgs/sync-engine-harness-ts/open-harness-sqlite';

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
