import type { SqlClient } from '@platform/sql-client-shared/interface';
import { retypeSql, type Sql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';

function rowStatement(statement: Sql<unknown>): Sql<Record<string, unknown>> {
  return retypeSql<Record<string, unknown>>(statement);
}

export function queryCtxOver(db: SqlClient, env: QueryCtx['env']): QueryCtx {
  return {
    db: { query: (statement) => db.query(rowStatement(statement)) },
    env,
  };
}
