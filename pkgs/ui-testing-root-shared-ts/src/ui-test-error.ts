import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class UiTestError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    assert.nonEmptyString(message, 'UiTestError: message must be non-empty');
    super(message, options);
    this.name = 'UiTestError';
  }
}
