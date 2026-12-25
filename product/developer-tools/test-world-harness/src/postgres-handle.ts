import type { ConflictBackoff } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import { retryingConflicts } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import { bootHarnessPostgres } from './boot-harness-postgres';
import { sqlDataCheckpoint } from './sql-data-checkpoint';
import type { HarnessSql } from './sql-types';
import { sharedSqlClient } from './sql-types';

type BootedPostgres = Awaited<ReturnType<typeof bootHarnessPostgres>>;

export function postgresHandle(
  pg: Pick<BootedPostgres, 'pool' | 'sqlClient' | 'stop'>
): HarnessSql {
  const shared = sharedSqlClient(pg.sqlClient);
  return {
    pool: pg.pool,
    get sqlClient() {
      return shared;
    },
    databaseName: 'harness_postgres',
    disconnect: () => pg.stop(),
    reset: () => Promise.resolve(),
    ...sqlDataCheckpoint(pg.sqlClient),
  };
}

export async function openStackSql(
  databaseUrl: string,
  backoff: ConflictBackoff
): Promise<HarnessSql> {
  const pg = await bootHarnessPostgres(databaseUrl);
  return postgresHandle({
    pool: pg.pool,
    sqlClient: retryingConflicts(pg.sqlClient, backoff),
    stop: () => pg.stop(),
  });
}
