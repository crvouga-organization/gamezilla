import type { Pool } from '@platform/sql-client-postgres-shared/pg-types';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@platform/sql-client-shared/interface';

type RequestDbPostgres = {
  readonly kind: 'postgres';
  readonly sqlClient: PostgresSqlClient;
  readonly pool: Pool;
};

type RequestDbSqlite = {
  readonly kind: 'sqlite';
  readonly sqlClient: SqlClient;
  readonly sqlite?: unknown;
};

export type RequestDb = RequestDbPostgres | RequestDbSqlite;
