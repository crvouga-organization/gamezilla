import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Context } from 'hono';

export type SyncSqlVariables = {
  sqlClient: SqlClient;
};

export function resolveRequestSql(
  c: Context<{ Variables: SyncSqlVariables }>,
  getSql: () => SqlClient
): SqlClient {
  const fromContext: SqlClient | undefined = c.get('sqlClient');
  if (fromContext !== undefined) return fromContext;
  return getSql();
}
