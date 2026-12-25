import { assert } from '@platform/assert-shared/singleton';

export class HarnessCrashError extends Error {
  constructor(message: string) {
    assert.nonEmptyString(
      message,
      'harness crash error message must be non-empty'
    );
    super(message);
    this.name = 'HarnessCrashError';
  }
}
