import { runDbSchemaContractTests } from '@pkgs/db-schema-root-shared-ts/contract-suite';
import { sqlite } from '@pkgs/db-schema-sqlite-shared-ts/driver';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';

runDbSchemaContractTests({
  name: 'emulates-sqlite',
  dialect: 'sqlite',
  async open() {
    const client = SqlClientImplEmulatesSqlite.open();
    await client.connect();
    return {
      client,
      reconcile: (schema) => sqlite(schema, client).reconcile(),
      close: () => client.disconnect(),
    };
  },
});
