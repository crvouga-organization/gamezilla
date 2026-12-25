import { assert } from '@platform/assert-shared/singleton';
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
