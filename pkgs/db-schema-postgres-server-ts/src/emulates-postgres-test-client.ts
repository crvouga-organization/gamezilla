import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import {
  createPostgresDbScope,
  quotePgIdent,
} from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { raw } from '@pkgs/sql-root-shared-ts/sql';

export type EmulatesPostgresTestClientBundle = {
  readonly sqlClient: PostgresSqlClient;
  close(): Promise<void>;
};

export async function createEmulatesPostgresTestClient(
  schema = 'app_schema'
): Promise<EmulatesPostgresTestClientBundle> {
  const dbScope = createPostgresDbScope(schema);
  const base = SqlClientImplEmulatesPostgres.open({
    seed: 1,
    dbScope,
    installSqliteCompat: false,
  });
  await base.connect();
  const quoted = quotePgIdent(dbScope.schema);

  await base.run(raw(`CREATE SCHEMA IF NOT EXISTS ${quoted}`));
  await base.run(raw(`SET search_path TO ${quoted}`));

  const sqlClient: PostgresSqlClient = {
    dbScope,
    connect: () => base.connect(),
    disconnect: () => base.disconnect(),
    query: (q) => base.query(q),
    run: (q) => base.run(q),
    prepare: (q) => base.prepare(q),
    transaction: <T>(fn: (tx: SqlClient) => Promise<T>) => base.transaction(fn),
  };

  return {
    sqlClient,
    close: () => base.disconnect(),
  };
}
