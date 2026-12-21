import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class TtsClientError extends Error {
  readonly __ttsClientError = true as const;

  constructor(
    message: string,
    readonly status: number
  ) {
    assert.nonEmptyString(message, 'TtsClientError message must be non-empty');
    assert.nonNegativeInteger(
      status,
      'TtsClientError status must be a non-negative integer'
    );
    super(message);
    this.name = 'TtsClientError';
  }
}
