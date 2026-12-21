import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { SecretStoreError } from './secret-store-error';

export class SecretBlankError extends SecretStoreError {
  constructor(readonly secretName: string) {
    assert.nonEmptyString(
      secretName,
      'secret blank error requires secret name'
    );
    super(`Secret "${secretName}" is present but empty or whitespace-only`);
    this.name = 'SecretBlankError';
  }
}
