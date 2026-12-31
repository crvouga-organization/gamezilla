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
    const login = decodeURIComponent(new URL(url).username);
    if (
      !principal ||
      (principal !== login && principal !== login.split('.')[0])
    )
      throw new Error('Unexpected PostgreSQL session for ' + expected);
    return principal;
  } finally {
    await sqlClient.disconnect();
  }
}

const runtime = await assertPrincipal('runtime', process.env['RUNTIME_URL']);
const delivery = await assertPrincipal('delivery', process.env['DELIVERY_URL']);
const connectionString = process.env['DATABASE_MAINTENANCE_URL'];
if (!connectionString)
  throw new Error('Missing database provisioning credential');
const { sqlClient } = await openPgClient({
  connectionString,
  dbScope: appPostgresDbScope(),
});
try {
  await installPostgresSqliteCompat({ sqlClient });
  await installDelivery(sqlClient, { runtime, delivery });
} finally {
  await sqlClient.disconnect();
}
