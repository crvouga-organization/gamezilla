import type { ClientConfigDbRow } from '@product/app-config-shared/parse-client-config';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';

export type ClientConfigRow = ClientConfigDbRow;

export function clientConfigRowsQuery(): Sql<ClientConfigRow> {
  return sql<ClientConfigRow>`
    SELECT id, value, deleted_at
    FROM client_config
    WHERE deleted_at IS NULL
  `;
}
