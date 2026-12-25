import { postgres } from '@pkgs/db-schema-postgres-shared-ts/driver';
import { runDbSchemaContractTests } from '@pkgs/db-schema-root-shared-ts/contract-suite';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';

runDbSchemaContractTests({
  name: 'emulates-postgres',
  dialect: 'postgres',
  async open() {
    const client = SqlClientImplEmulatesPostgres.open({
      dbScope: createPostgresDbScope('contract'),
      seed: 1,
    });
    await client.connect();
    return {
      client,
      reconcile: (schema) =>
        postgres(schema, client, {
          skipAdvisoryLock: true,
        }).reconcile(),
      close: () => client.disconnect(),
    };
  },
});
