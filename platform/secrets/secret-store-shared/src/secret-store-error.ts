import { assert } from '@platform/assert-shared/singleton';

export class SecretStoreError extends Error {
  constructor(message: string) {
    assert.nonEmptyString(message, 'secret store error requires message');
    super(message);
    this.name = 'SecretStoreError';
  }
}
