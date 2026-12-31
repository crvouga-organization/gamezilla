// @io-wall-ok clock process environment

import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { fairPlayQueue } from '@product/fair-play-server/fair-play-queue';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const connectionString = process.env['DATABASE_URL']?.trim();
if (!connectionString)
  throw new Error('Provide DATABASE_URL through the configured secrets runner');
const { sqlClient } = await openPgClient({
  connectionString,
  dbScope: appPostgresDbScope(),
});
try {
  for (const entry of await fairPlayQueue(sqlClient, new Date()))
    process.stdout.write(`${JSON.stringify(entry)}\n`);
} finally {
  await sqlClient.disconnect();
}
