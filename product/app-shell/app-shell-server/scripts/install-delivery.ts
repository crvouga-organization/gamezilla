// @io-wall-ok environment
import { deliverySession } from '@platform/db-schema-postgres-shared/delivery';
import { installPostgresSqliteCompat } from '@platform/postgres-sqlite-compat-shared/install';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { installDelivery } from '../src/install-delivery';

async function assertPrincipal(expected: string, url: string | undefined) {
  if (!url) throw new Error('Missing database principal URL');
  const { sqlClient } = await openPgClient({
    connectionString: url,
    dbScope: appPostgresDbScope(),
  });
  try {
    const { principal } = await deliverySession(sqlClient);
    if (principal !== expected)
      throw new Error('Unexpected PostgreSQL session for ' + expected);
  } finally {
    await sqlClient.disconnect();
  }
}

await assertPrincipal('runtime', process.env['RUNTIME_URL']);
await assertPrincipal('delivery', process.env['DELIVERY_URL']);
const connectionString = process.env['DATABASE_MAINTENANCE_URL'];
if (!connectionString)
  throw new Error('Missing database provisioning credential');
const { sqlClient } = await openPgClient({
  connectionString,
  dbScope: appPostgresDbScope(),
});
try {
  await installPostgresSqliteCompat({ sqlClient });
  await installDelivery(sqlClient);
} finally {
  await sqlClient.disconnect();
}
