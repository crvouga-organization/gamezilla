// @io-wall-ok random

import { wallClock } from '@platform/clock-shared/wall';
import { createLogger } from '@platform/logger-shared/logger';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import { assertNonProdDatabaseUrl } from '@product/infra-storage-shared/database-url-policy';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import type { LocalAdminIdentity } from './local-admin-accounts';
import { LocalAdminSeeder } from './local-admin-seeder';

export async function localAdminEnv(
  databaseUrl: string,
  identities: readonly LocalAdminIdentity[]
) {
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(databaseUrl).hostname)
  )
    throw new Error('Local admin accounts require a loopback database');
  await assertNonProdDatabaseUrl(databaseUrl);
  const { pool, sqlClient } = createPgPool({
    connectionString: databaseUrl,
    dbScope: appPostgresDbScope(),
    max: 1,
  });
  try {
    const seeder = new LocalAdminSeeder(
      {
        clock: wallClock,
        createId: () => crypto.randomUUID(),
      },
      identities
    );
    await seeder.seed({
      sqlClient,
      logger: createLogger({
        name: 'localhost-stack:admins',
        now: wallClock.now,
      }),
    });
    return { ADMIN_ACCOUNT_IDS: JSON.stringify(seeder.accountIds) };
  } finally {
    await pool.end();
  }
}
