import { expect, test } from 'bun:test';
import { FRIENDS_PRIVACY } from '@product/friends-shared/account-privacy';

test('the friends privacy contribution declares its tables and immediate withdrawal', () => {
  expect(FRIENDS_PRIVACY.name).toBe('friends and requests');
  expect(FRIENDS_PRIVACY.tables).toEqual([
    'friends_reports',
    'friends_requests',
    'friends_friendships',
    'friends_blocks',
  ]);
  expect(FRIENDS_PRIVACY.withdrawalStatus).toBe('immediate');
});
