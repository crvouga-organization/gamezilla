import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { quotePgIdent } from '@platform/sql-client-shared/postgres-db-scope';
import { raw } from '@platform/sql-shared/sql';
import { assertPgSessionSchema } from './session-schema';

export async function ensurePostgresSchema(
  sqlClient: SqlClient,
  dbScope: PostgresDbScope
): Promise<void> {
  if (dbScope.schema === 'public') {
    await sqlClient.run(raw('CREATE SCHEMA IF NOT EXISTS public'));
    return;
  }
  await sqlClient.run(
    raw(`CREATE SCHEMA IF NOT EXISTS ${quotePgIdent(dbScope.schema)}`)
  );
  await assertPgSessionSchema(toPgQueryable(sqlClient), dbScope);
}

function toPgQueryable(sqlClient: SqlClient): {
  query<R extends Record<string, unknown>>(
    queryText: string
  ): Promise<{ rows: R[] }>;
} {
  return {
    query: async <R extends Record<string, unknown>>(queryText: string) => ({
      rows: await sqlClient.query(raw<R>(queryText)),
    }),
  };
}
