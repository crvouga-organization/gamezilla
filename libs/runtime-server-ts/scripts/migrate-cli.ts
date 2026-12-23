// @io-wall-ok process
// @api-wall-ok

import { migratePostgresApp } from '@libs/runtime-server-ts/migrate';
import { formatMigrateErrorDetail } from '@libs/runtime-server-ts/migrate-retry';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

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
