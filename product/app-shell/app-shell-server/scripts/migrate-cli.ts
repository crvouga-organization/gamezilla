// @io-wall-ok process
// @api-wall-ok

import { assert } from '@platform/assert-shared/singleton';
import { migratePostgresApp } from '@product/app-shell-server/migrate';
import { formatMigrateErrorDetail } from '@product/app-shell-server/migrate-retry';

const wait = process.argv.includes('--wait');
const databaseUrlFlag = process.argv.find((arg) =>
  arg.startsWith('--database-url=')
);
const databaseUrl = databaseUrlFlag?.slice('--database-url='.length);
const phaseFlag = process.argv.find((arg) => arg.startsWith('--phase='));
const phase = phaseFlag?.slice('--phase='.length) ?? 'all';
assert.ok(
  phase === 'all' ||
    phase === 'schema' ||
    phase === 'indexes' ||
    phase === 'packs',
  'api:db:migrate: --phase is all, schema, indexes or packs',
  { phase }
);

await migratePostgresApp(
  databaseUrl === undefined ? { wait, phase } : { wait, phase, databaseUrl }
).catch((error: unknown) => {
  const detail = formatMigrateErrorDetail(error);
  assert.fail('api:db:migrate failed', {
    phase,
    summary: detail.summary,
    ...detail.context,
  });
});
