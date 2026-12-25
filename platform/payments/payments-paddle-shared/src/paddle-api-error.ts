import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class PaddleApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    readonly detail: string | null
  ) {
    assert.positiveInteger(
      status,
      'Paddle HTTP status must be a positive integer'
    );
    super(
      `paddle: HTTP ${String(status)}${code === null ? '' : ` ${code}`}${detail === null ? '' : `: ${detail}`}`
    );
    this.name = 'PaddleApiError';
  }
}
