import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Context } from 'hono';

export type SyncSqlVariables = {
  sqlClient: SqlClient;
};

function optionalSql(value: SqlClient | undefined): SqlClient | undefined {
  return value;
}

export function resolveRequestSql(
  c: Context<{ Variables: SyncSqlVariables }>,
  getSql: () => SqlClient
): SqlClient {
  const fromContext = optionalSql(c.get('sqlClient'));
  if (fromContext !== undefined) return fromContext;
  return getSql();
}
