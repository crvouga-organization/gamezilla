// @io-wall-ok process
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NAMESPACE } from '@libs/product-identity-shared-ts/product-identity';

export function localVerifyLeasePath(home: string = homedir()): string {
  return join(home, '.cache', NAMESPACE, 'local-verify.sqlite');
}
