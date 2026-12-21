import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class UnauthorizedError extends Error {
  constructor(message = 'Unauthorized') {
    assert.string(message, 'UnauthorizedError message must be a string');
    super(message);
    this.name = 'UnauthorizedError';
  }
}
