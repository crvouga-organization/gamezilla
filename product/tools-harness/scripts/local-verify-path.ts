// @io-wall-ok filesystem process
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import fixture from '@product/identity-data/fixtures/verification-identity.json' with {
  type: 'json',
};

const namespace = existsSync(
  join(import.meta.dirname, '../../product-identity/product-identity.json')
)
  ? (await import('@product/identity-shared/product-identity'))
      .NAMESPACE
  : fixture.technical.namespace;

export function localVerifyLeasePath(home: string = homedir()): string {
  return join(home, '.cache', namespace, 'local-verify.sqlite');
}
