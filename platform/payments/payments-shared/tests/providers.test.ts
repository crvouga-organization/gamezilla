import { describe, expect, test } from 'bun:test';

import { CONTRACT_OFFER } from '@platform/payments-shared/contract-fixtures';
import {
  createSubscriptionProviders,
  isTestSubscriptionProvider,
  subscriptionCallbackPath,
} from '@platform/payments-shared/providers';
import type {
  SubscriptionBilling,
  SubscriptionChange,
  SubscriptionListRequest,
} from '@platform/payments-shared/subscription';
import {
  paidCheckoutSource,
  subscriptionSource,
} from '@platform/payments-shared/subscription-source';

function adapter(provider: string): SubscriptionBilling {
  const unused = () => Promise.reject(new Error('unused'));
  return {
    provider,
    cancelSubscription: () =>
      Promise.reject(new Error('cancellation is outside this fixture')),
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: () => Promise.resolve([]),
    refundPayment: () =>
      Promise.reject(new Error('refund is outside this fixture')),
    startCheckout: unused,
    openPortal: unused,
    readCallback: unused,
    readSubscription: unused,
    readPaidCheckout: unused,
    listSubscriptions: unused,
  };
}

describe('createSubscriptionProviders', () => {
  test('indexes every adapter and picks the checkout one', () => {
    const a = adapter('alpha');
    const b = adapter('beta');
    const providers = createSubscriptionProviders({
      all: [a, b],
      checkout: 'beta',
    });
    expect(providers.checkout).toBe(b);
    expect([...providers.byId.keys()]).toEqual(['alpha', 'beta']);
  });

  test('two adapters may not share an id', () => {
    expect(() =>
      createSubscriptionProviders({
        all: [adapter('alpha'), adapter('alpha')],
        checkout: 'alpha',
      })
    ).toThrow("two adapters claim provider id 'alpha'");
  });

  test('the checkout provider must be configured', () => {
    expect(() =>
      createSubscriptionProviders({ all: [adapter('alpha')], checkout: 'beta' })
    ).toThrow("checkout provider 'beta' is not configured");
  });

  test('ids must be slugs', () => {
    for (const bad of ['', 'Stripe', 'a/b', '1st', 'a b']) {
      expect(() =>
        createSubscriptionProviders({ all: [adapter(bad)], checkout: bad })
      ).toThrow('must be a lowercase slug');
    }
  });
});

test('createSubscriptionProviders registers a distinct test checkout provider instance', () => {
  const live = adapter('stripe');
  const testAdapter = adapter('stripe-test');
  const providers = createSubscriptionProviders({
    all: [live, testAdapter],
    checkout: 'stripe',
    testCheckout: 'stripe-test',
    requireTestCheckoutForSynthetic: true,
  });
  expect(providers.checkout).toBe(live);
  expect(providers.testCheckout).toBe(testAdapter);
  expect(providers.requireTestCheckoutForSynthetic).toBe(true);
  expect(isTestSubscriptionProvider(providers, 'stripe-test')).toBe(true);
  expect(isTestSubscriptionProvider(providers, 'stripe')).toBe(false);
  expect(() =>
    createSubscriptionProviders({
      all: [live],
      checkout: 'stripe',
      testCheckout: 'stripe',
    })
  ).toThrow('distinct instance');
  expect(() =>
    createSubscriptionProviders({
      all: [live],
      checkout: 'stripe',
      testCheckout: 'stripe-test',
    })
  ).toThrow("test checkout provider 'stripe-test' is not configured");
});

describe('subscriptionCallbackPath', () => {
  test('one path per provider below the offer callback path', () => {
    expect(subscriptionCallbackPath(CONTRACT_OFFER, 'paddle')).toBe(
      '/api/billing/callback/paddle'
    );
    expect(() => subscriptionCallbackPath(CONTRACT_OFFER, '../x')).toThrow();
  });
});

function live(provider: string, customerId: string): SubscriptionChange {
  return {
    provider,
    customerId,
    subscriptionId: provider + '-subscription',
    offerPriceKey: 'monthly',
    subscription: {
      status: 'active',
      periodEndMs: 1_900_000_000_000,
      endsAtPeriodEnd: false,
    },
  };
}

function discoveryFixture() {
  const requests: { provider: string; request: SubscriptionListRequest }[] = [];
  const continuation = 'page/"next"?token=+&part=2';
  function paged(provider: string): SubscriptionBilling {
    return {
      ...adapter(provider),
      async listSubscriptions(request) {
        requests.push({ provider, request });
        const first = provider === 'alpha' && request.cursor === null;
        if (first) return { subscriptions: [], cursor: continuation };
        const change = live(provider, 'shared-customer');
        return {
          subscriptions: [
            {
              subscriptionId: change.subscriptionId,
              customerId: change.customerId,
              accountId: 'account',
              subscription: change.subscription,
            },
          ],
          cursor: null,
        };
      },
    };
  }
  const providers = createSubscriptionProviders({
    all: [paged('alpha'), paged('beta')],
    checkout: 'beta',
  });
  const { discover } = subscriptionSource(providers);
  if (discover === undefined) throw new Error('missing subscription discovery');
  return { discover, requests, continuation };
}

test('discovery follows an empty provider page before advancing to the next provider', async () => {
  const { discover, requests, continuation } = discoveryFixture();
  const first = await discover(null);
  expect(first.keys).toEqual([]);
  expect(first.next).not.toBeNull();
  const second = await discover(first.next);
  expect(second.keys).toEqual([
    { provider: 'alpha', customerId: 'shared-customer' },
  ]);
  expect(second.next).not.toBeNull();
  expect(await discover(second.next)).toEqual({
    keys: [{ provider: 'beta', customerId: 'shared-customer' }],
    next: null,
  });
  const request = {
    limit: 100,
    customerId: null,
    endedSinceMs: null,
    cursor: null,
  };
  expect(requests).toEqual([
    { provider: 'alpha', request },
    { provider: 'alpha', request: { ...request, cursor: continuation } },
    { provider: 'beta', request },
  ]);
});

test('discovery rejects malformed and retired provider cursors before any provider reads', async () => {
  const { discover, requests } = discoveryFixture();
  for (const invalid of [
    null,
    [],
    {},
    { provider: 'alpha' },
    { provider: 4, cursor: null },
    { provider: 'alpha', cursor: 12 },
  ]) {
    await expect(discover(JSON.stringify(invalid))).rejects.toThrow(
      'malformed'
    );
  }
  await expect(discover('{')).rejects.toThrow(SyntaxError);
  await expect(
    discover(JSON.stringify({ provider: 'retired', cursor: null }))
  ).rejects.toThrow("names 'retired'");
  expect(requests).toEqual([]);
});

test('live reads use the exact customer and provider while checkout reads use the designated adapter', async () => {
  const providers = createSubscriptionProviders({
    all: [
      {
        ...adapter('alpha'),
        readLiveSubscription: async (customerId) => live('alpha', customerId),
      },
      {
        ...adapter('beta'),
        readPaidCheckout: async (sessionId) =>
          sessionId === 'paid'
            ? { accountId: 'buyer', change: live('beta', 'alpha-customer') }
            : null,
      },
    ],
    checkout: 'beta',
  });
  const subscriptions = subscriptionSource(providers);
  const checkouts = paidCheckoutSource(providers);
  const customerId = 'alpha-customer';
  expect(
    await subscriptions.readAuthoritative({ provider: 'alpha', customerId })
  ).toEqual(live('alpha', customerId));
  expect(
    await subscriptions.readAuthoritative({ provider: 'beta', customerId })
  ).toBeNull();
  await expect(
    subscriptions.readAuthoritative({ provider: 'unknown', customerId })
  ).rejects.toThrow("provider 'unknown' is not configured");
  expect(await checkouts.readAuthoritative('paid')).toEqual({
    accountId: 'buyer',
    change: live('beta', customerId),
  });
  expect(await checkouts.readAuthoritative('open')).toBeNull();
  expect(checkouts.discover).toBeUndefined();
});

test('without any configured providers discovery is empty and direct reads cannot claim absence of payment', async () => {
  const subscriptions = subscriptionSource(null);
  expect(await subscriptions.discover?.(null)).toEqual({
    keys: [],
    next: null,
  });
  await expect(
    subscriptions.readAuthoritative({
      provider: 'alpha',
      customerId: 'customer',
    })
  ).rejects.toThrow('not configured');
  await expect(
    paidCheckoutSource(null).readAuthoritative('paid')
  ).rejects.toThrow('no checkout provider');
});
