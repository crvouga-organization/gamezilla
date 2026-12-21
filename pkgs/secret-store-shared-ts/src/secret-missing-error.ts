import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { SecretStoreError } from './secret-store-error';

export class SecretMissingError extends SecretStoreError {
  constructor(readonly secretName: string) {
    assert.nonEmptyString(
      secretName,
      'secret missing error requires secret name'
    );
    super(`Secret "${secretName}" is missing from the secret store`);
    this.name = 'SecretMissingError';
  }
}
