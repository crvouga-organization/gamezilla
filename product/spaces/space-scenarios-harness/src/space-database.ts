import sql from '@platform/sql-shared/sql';
import type { HarnessSqliteBundle } from '@platform/sync-engine-harness/open-harness-sqlite';
import { openHarnessSqliteServer } from '@platform/sync-engine-harness/open-harness-sqlite';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { SPACE_SCHEMA } from '@product/space-server-harness/space-tables';

export type SpaceDatabase = HarnessSqliteBundle['sqlClient'];

export async function openSpaceDatabase(
  session: Session
): Promise<SpaceDatabase> {
  const { sqlClient, close } = await openHarnessSqliteServer({
    domainSchema: SPACE_SCHEMA,
    cacheTableNames: [],
  });
  session.onDispose(close);
  await sqlClient.run(
    sql`CREATE TABLE auth_account_devices (user_id TEXT, device_id TEXT)`
  );
  return sqlClient;
}
