import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { runDbSchemaContractTests } from '@platform/db-schema-shared/contract-suite';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';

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
