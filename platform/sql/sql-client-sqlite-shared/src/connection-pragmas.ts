import type { SqlClient } from '@platform/sql-client-shared/interface';
import { runSqlStatements } from '@platform/sql-client-shared/statements';
import { raw } from '@platform/sql-shared/sql';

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
