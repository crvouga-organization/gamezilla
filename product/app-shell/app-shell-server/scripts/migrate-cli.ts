// @io-wall-ok process
// @api-wall-ok

import { assert } from '@platform/assert-shared/singleton';
import { runMigration } from '@product/app-shell-server/run-migration';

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

await runMigration(
  databaseUrl === undefined ? { wait, phase } : { wait, phase, databaseUrl }
);
