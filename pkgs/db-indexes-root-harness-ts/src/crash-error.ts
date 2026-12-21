import { assert } from '@pkgs/assert-root-shared-ts/singleton';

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
