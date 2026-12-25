import { expect, test } from 'bun:test';
import { LINKED_SESSION_SUBSCRIPTION_LIMIT } from '@platform/sign-in-shared/linked-subscription-prefetch';
import { ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT } from '@product/permissions-shared/read-access';

test('the linked session subscription read matches the access-cache probe size', () => {
  expect(LINKED_SESSION_SUBSCRIPTION_LIMIT).toBe(
    ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT + 1
  );
});
