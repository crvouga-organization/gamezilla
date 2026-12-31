import { assert } from '@platform/assert-shared/singleton';

export class SyncApiAuthError extends Error {
  readonly reason: 'expired' | 'revoked' | 'upgrade_required';
  constructor(
    reason: 'expired' | 'revoked' | 'upgrade_required',
    message?: string
  ) {
    assert.oneOf(
      reason,
      ['expired', 'revoked', 'upgrade_required'] as const,
      'sync auth error requires valid reason'
    );
    super(message ?? `auth:${reason}`);
    this.reason = reason;
  }
}
