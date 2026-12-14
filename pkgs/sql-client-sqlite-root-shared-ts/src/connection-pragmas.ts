import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { runSqlStatements } from '@pkgs/sql-client-root-shared-ts/statements';
import { raw } from '@pkgs/sql-root-shared-ts/sql';

export function applySqliteSessionPragmas(
  client: Pick<SqlClient, 'run' | 'runBatch'>
): Promise<void> {
  return runSqlStatements(client, [
    raw('PRAGMA foreign_keys = ON'),
    raw('PRAGMA busy_timeout = 5000'),
    raw('PRAGMA temp_store = MEMORY'),
  ]);
}

export async function applySqliteConnectionPragmas(
  client: Pick<SqlClient, 'run'>
): Promise<void> {
  await applySqliteSessionPragmas(client);
  await client.run(raw('PRAGMA journal_mode = MEMORY'));
}
