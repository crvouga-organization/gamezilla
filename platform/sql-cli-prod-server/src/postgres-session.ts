import { PROD_SQL_STATEMENT_TIMEOUT_MS } from '@platform/sql-cli-prod-shared/protocol';
import type { OpenedSession } from '@platform/sql-cli-prod-shared/runner';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';

type PgResult = {
  readonly fields?: readonly { readonly name: string }[];
  readonly rows?: readonly (readonly unknown[])[] | null;
};

export async function openReadOnlySession(
  databaseUrl: string
): Promise<OpenedSession> {
  if (databaseUrl === '') throw new Error('OBS_READONLY_DATABASE_URL is unset');
  const opened = await openPgClient({
    connectionString: databaseUrl,
    dbScope: createPostgresDbScope('public'),
    skipDefaultPublicPin: true,
    clientOptions: {
      application_name: 'prod-sql-read-only',
      connectionTimeoutMillis: 15_000,
      query_timeout: PROD_SQL_STATEMENT_TIMEOUT_MS + 5_000,
    },
  });
  return {
    session: {
      async query(text, options) {
        const result: PgResult = await opened.client.queryArray({
          text,
          rowMode: 'array',
          ...(options?.singleStatement === true
            ? { queryMode: 'extended' }
            : {}),
        });
        return {
          columns: (result.fields ?? []).map((field) => field.name),
          rows: result.rows ?? [],
        };
      },
    },
    close: () => opened.client.end(),
  };
}
