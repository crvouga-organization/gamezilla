import { describe, expect, test } from 'bun:test';
import { withStatementTimeoutRetry } from '../src/multiplayer-space-query';

describe('withStatementTimeoutRetry', () => {
  test('retries once after a statement timeout and keeps the result', async () => {
    let attempts = 0;
    const result = await withStatementTimeoutRetry(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw Object.assign(
          new Error('canceling statement due to statement timeout'),
          { code: '57014' }
        );
      }
      return 'profile-row';
    });
    expect(result).toBe('profile-row');
    expect(attempts).toBe(2);
  });

  test('does not retry other failures', async () => {
    let attempts = 0;
    await expect(
      withStatementTimeoutRetry(async () => {
        attempts += 1;
        throw new Error('permission denied');
      })
    ).rejects.toThrow('permission denied');
    expect(attempts).toBe(1);
  });
});
