import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { kvSchema } from '@platform/kv-shared/tables';
import { outboxDeliveries } from '@platform/outbox-shared/tables';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';

export const LEGACY_OUTBOX = registerTables([
  defineTable({
    domain: 'outbox',
    name: 'outbox_events',
    columns: { type: 'text', payload: 'json', available_at: 'timestamp' },
    indexes: ['type', 'available_at'],
  }),
  outboxDeliveries,
]);

export async function priorFrameworkSeed() {
  const client = SqlClientImplEmulatesPostgres.open();
  await client.connect();
  try {
    for (const schema of [LEGACY_OUTBOX, kvSchema])
      await reconcilePostgresSchema(
        client,
        schema,
        createPostgresDbScope('public'),
        {
          skipAdvisoryLock: true,
          alreadyInTransaction: false,
          indexPhase: 'inline',
        }
      );
    await client.run(
      sql`INSERT INTO kv (id, key, value) VALUES (${'canonical'}, ${'canonical'}, ${'"stale-generated-value"'})`
    );
    return client.exportDatabaseBytes();
  } finally {
    await client.disconnect();
  }
}
