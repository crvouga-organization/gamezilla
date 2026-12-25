import { runDbSchemaContractTests } from '@platform/db-schema-shared/contract-suite';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';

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
