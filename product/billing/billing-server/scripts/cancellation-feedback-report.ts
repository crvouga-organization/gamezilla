// @io-wall-ok process environment

import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { cancellationFeedbackReportCommand } from '@product/billing-server/cancellation-feedback-report';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const connectionString = process.env['DATABASE_URL']?.trim();
if (!connectionString)
  throw new Error('Provide DATABASE_URL through the configured secrets runner');
const { sqlClient } = await openPgClient({
  connectionString,
  dbScope: appPostgresDbScope(),
});
try {
  const report = await cancellationFeedbackReportCommand(
    sqlClient,
    process.argv.slice(2)
  );
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} finally {
  await sqlClient.disconnect();
}
