import { withPostgresReadBatching } from '@platform/sql-client-postgres-server/coalesce-postgres-reads';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';

export function admissionDb(sqlClient: SqlClient): SqlClient {
  return withPostgresReadBatching(withScopedRequestCache(sqlClient), {
    lanes: 1,
  });
}
