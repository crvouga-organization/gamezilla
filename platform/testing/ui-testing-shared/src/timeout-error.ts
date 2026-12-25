import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { UiTestError } from './ui-test-error';

export class TimeoutError extends UiTestError {
  readonly timeoutMs: number;

  constructor(
    message: string,
    timeoutMs: number,
    options?: { cause?: unknown }
  ) {
    assert.nonNegative(
      timeoutMs,
      'TimeoutError: timeoutMs must be non-negative'
    );
    super(message, options);
    this.name = 'TimeoutError';
    this.timeoutMs = timeoutMs;
  }
}
