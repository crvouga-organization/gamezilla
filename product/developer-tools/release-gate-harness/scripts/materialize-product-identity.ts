// @io-wall-ok process environment

import { join } from 'node:path';
import { writeGenerated } from '@platform/workspace-cli-harness/write-generated';
import { materializedIdentity } from './materialize-product-identity-input';

const path = join(
  import.meta.dirname,
  '../../../brand/product-identity-shared-neutral/product-identity.json'
);
export function materializeIdentity(development: boolean) {
  const raw = process.env['PRODUCT_IDENTITY_JSON'];
  const fixture =
    development && process.env['PRODUCT_IDENTITY_MODE'] === 'fixture';
  const mode =
    fixture || (development && raw === undefined) ? 'fixture' : 'configured';
  const identity = materializedIdentity(raw, mode === 'fixture');
  writeGenerated(path, `${JSON.stringify(identity, null, 2)}\n`);
  return mode;
}

if (import.meta.main) {
  const mode = materializeIdentity(process.argv.includes('--development'));
  process.stdout.write(
    `identity: materialized ${mode} configuration (values omitted)\n`
  );
}
