import type { SqlClient } from '@platform/sql-client-shared/interface';

export type ClientWrap = (client: SqlClient) => SqlClient;
