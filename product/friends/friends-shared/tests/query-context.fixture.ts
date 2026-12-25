import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { retypeSql, type Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';

function rowStatement(statement: Sql<unknown>): Sql<Record<string, unknown>> {
  return retypeSql<Record<string, unknown>>(statement);
}

export function queryCtxOver(db: SqlClient, env: QueryCtx['env']): QueryCtx {
  return {
    db: { query: (statement) => db.query(rowStatement(statement)) },
    env,
  };
}
