import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class SyncHttpPayloadTooLargeError extends Error {
  override readonly name = 'SyncHttpPayloadTooLargeError';
  readonly maxBytes: number | null;

  constructor(maxBytes: number | null) {
    assert.ok(
      maxBytes === null || (Number.isFinite(maxBytes) && maxBytes >= 0),
      'payload limit maxBytes must be null or non-negative'
    );
    super(`payload_too_large:${maxBytes ?? 'unknown'}`);
    this.maxBytes = maxBytes;
  }
}
