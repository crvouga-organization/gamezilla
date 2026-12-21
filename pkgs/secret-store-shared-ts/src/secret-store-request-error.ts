import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { SecretStoreError } from './secret-store-error';

export class SecretStoreRequestError extends SecretStoreError {
  constructor(
    message: string,
    readonly status?: number
  ) {
    assert.nonEmptyString(
      message,
      'secret store request error requires message'
    );
    super(message);
    this.name = 'SecretStoreRequestError';
  }
}
