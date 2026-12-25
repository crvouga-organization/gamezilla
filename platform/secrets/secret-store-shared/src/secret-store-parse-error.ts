import { assert } from '@platform/assert-shared/singleton';
import { SecretStoreError } from './secret-store-error';

export class SecretStoreParseError extends SecretStoreError {
  constructor(message: string) {
    assert.nonEmptyString(message, 'secret store parse error requires message');
    super(message);
    this.name = 'SecretStoreParseError';
  }
}
