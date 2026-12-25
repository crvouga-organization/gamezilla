// @io-wall-ok process random

import { wallClock } from '@platform/clock-shared/wall';
import { createLogger } from '@platform/logger-shared/logger';
import { LOCAL_DATABASE_URL } from '@platform/postgres-local-shared/ports';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import { reconcilePostgres } from '@product/app-shell-server/reconcile-postgres';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

export async function runLocalMigrate(
  databaseUrl: string = LOCAL_DATABASE_URL
): Promise<void> {
  process.stdout.write('[postgres] reconciling…\n');
  const dbScope = appPostgresDbScope();
  const logger = createLogger({
    name: 'postgres:migrate',
    now: wallClock.now,
  });
  const { pool, sqlClient } = createPgPool({
    connectionString: databaseUrl,
    dbScope,
    max: 1,
  });
  try {
    await reconcilePostgres({
      sqlClient,
      logger,
      dbScope,
      clock: wallClock,
      reuseRecentIndexReconcile: true,
      createId: () => crypto.randomUUID(),
    });
  } finally {
    await pool.end();
  }
  process.stdout.write('[postgres] reconcile complete\n');
}

if (import.meta.main) {
  await runLocalMigrate();
}
