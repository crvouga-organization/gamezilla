import { expect, test } from 'bun:test';
import { ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT } from '@libs/permissions-shared-ts/read-access';
import { LINKED_SESSION_SUBSCRIPTION_LIMIT } from '@pkgs/auth-root-shared-ts/linked-subscription-prefetch';

test('the linked session subscription read matches the access-cache probe size', () => {
  expect(LINKED_SESSION_SUBSCRIPTION_LIMIT).toBe(
    ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT + 1
  );
});
