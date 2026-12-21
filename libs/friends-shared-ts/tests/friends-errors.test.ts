import { expect, test } from 'bun:test';
import {
  FriendsError,
  type FriendsErrorCode,
  isFriendsError,
} from '@libs/friends-shared-ts/friends-errors';

test('FriendsError assigns HTTP status for each known error code and rejects empty messages', () => {
  const cases: readonly (readonly [FriendsErrorCode, number])[] = [
    ['FRIENDS_SELF', 400],
    ['FRIENDS_ALREADY_FRIENDS', 409],
    ['FRIENDS_REQUEST_EXISTS', 409],
    ['FRIENDS_BLOCKED', 403],
    ['FRIENDS_NOT_FOUND', 404],
    ['FRIENDS_COOLDOWN', 429],
    ['FRIENDS_FORBIDDEN', 403],
  ];
  for (const [code, status] of cases) {
    const err = new FriendsError(code, `failed: ${code}`);
    expect(err.name).toBe('FriendsError');
    expect(err.code).toBe(code);
    expect(err.status).toBe(status);
    expect(err.message).toBe(`failed: ${code}`);
    expect(isFriendsError(err)).toBe(true);
  }
  expect(isFriendsError(new Error('other'))).toBe(false);
  expect(() => new FriendsError('FRIENDS_SELF', '')).toThrow();
});
