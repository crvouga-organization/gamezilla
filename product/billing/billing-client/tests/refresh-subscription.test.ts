import { expect, test } from 'bun:test';
import { refreshSubscription } from '@product/billing-client/refresh-subscription';

test('a subscription the provider confirms is read into the app', async () => {
  let refreshed = 0;
  const confirmed = await refreshSubscription({
    ask: async () => true,
    refresh: async () => {
      refreshed += 1;
    },
  });
  expect(confirmed).toBe(true);
  expect(refreshed).toBe(1);
});

test('a failed refresh after provider confirmation leaves the check unresolved', async () => {
  const confirmed = await refreshSubscription({
    ask: async () => true,
    refresh: async () => {
      throw new Error('Subscription sync failed');
    },
  });
  expect(confirmed).toBe(false);
});

test('no live subscription at the provider leaves the app as it is', async () => {
  let refreshed = 0;
  const confirmed = await refreshSubscription({
    ask: async () => false,
    refresh: async () => {
      refreshed += 1;
    },
  });
  expect(confirmed).toBe(false);
  expect(refreshed).toBe(0);
});

test('a failed request is a missed check, never a crash', async () => {
  let refreshed = 0;
  const confirmed = await refreshSubscription({
    ask: async () => {
      throw new Error('network down');
    },
    refresh: async () => {
      refreshed += 1;
    },
  });
  expect(confirmed).toBe(false);
  expect(refreshed).toBe(0);
});
