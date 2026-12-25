import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class SyncHttpServerError extends Error {
  override readonly name = 'SyncHttpServerError';
  readonly status: number;

  constructor(path: string, status: number, body: string) {
    assert.nonEmptyString(path, 'sync server error requires request path');
    assert.integer(status, 'sync server error requires integer status');
    super(`${path} failed (${status})${body.length > 0 ? `: ${body}` : ''}`);
    this.status = status;
  }
}
