import { assert } from '@platform/assert-shared/singleton';

export class UiTestError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    assert.nonEmptyString(message, 'UiTestError: message must be non-empty');
    super(message, options);
    this.name = 'UiTestError';
  }
}
