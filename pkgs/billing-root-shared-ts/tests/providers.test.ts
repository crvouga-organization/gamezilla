import { describe, expect, test } from 'bun:test';

import { CONTRACT_OFFER } from '@pkgs/billing-root-shared-ts/contract-fixtures';
import type {
  MembershipBilling,
  MembershipChange,
  MembershipListRequest,
} from '@pkgs/billing-root-shared-ts/membership';
import {
  membershipSource,
  paidCheckoutSource,
} from '@pkgs/billing-root-shared-ts/membership-source';
import {
  createMembershipProviders,
  membershipCallbackPath,
} from '@pkgs/billing-root-shared-ts/providers';

function adapter(provider: string): MembershipBilling {
  const unused = () => Promise.reject(new Error('unused'));
  return {
    provider,
    cancelMembership: () =>
      Promise.reject(new Error('cancellation is outside this fixture')),
    closeCheckouts: () => Promise.resolve(null),
    readLiveMembership: () => Promise.resolve(null),
    readPayments: () => Promise.resolve([]),
    refundPayment: () =>
      Promise.reject(new Error('refund is outside this fixture')),
    startCheckout: unused,
    openPortal: unused,
    readCallback: unused,
    readMembership: unused,
    readPaidCheckout: unused,
    listMemberships: unused,
  };
}

describe('createMembershipProviders', () => {
  test('indexes every adapter and picks the checkout one', () => {
    const a = adapter('alpha');
    const b = adapter('beta');
    const providers = createMembershipProviders({
      all: [a, b],
      checkout: 'beta',
    });
    expect(providers.checkout).toBe(b);
    expect([...providers.byId.keys()]).toEqual(['alpha', 'beta']);
  });

  test('two adapters may not share an id', () => {
    expect(() =>
      createMembershipProviders({
        all: [adapter('alpha'), adapter('alpha')],
        checkout: 'alpha',
      })
    ).toThrow("two adapters claim provider id 'alpha'");
  });

  test('the checkout provider must be configured', () => {
    expect(() =>
      createMembershipProviders({ all: [adapter('alpha')], checkout: 'beta' })
    ).toThrow("checkout provider 'beta' is not configured");
  });

  test('ids must be slugs', () => {
    for (const bad of ['', 'Stripe', 'a/b', '1st', 'a b']) {
      expect(() =>
        createMembershipProviders({ all: [adapter(bad)], checkout: bad })
      ).toThrow('must be a lowercase slug');
    }
  });
});

describe('membershipCallbackPath', () => {
  test('one path per provider below the offer callback path', () => {
    expect(membershipCallbackPath(CONTRACT_OFFER, 'paddle')).toBe(
      '/api/billing/callback/paddle'
    );
    expect(() => membershipCallbackPath(CONTRACT_OFFER, '../x')).toThrow();
  });
});

function live(provider: string, customerId: string): MembershipChange {
  return {
    provider,
    customerId,
    subscriptionId: provider + '-subscription',
    offerPriceKey: 'monthly',
    membership: {
      status: 'active',
      periodEndMs: 1_900_000_000_000,
      endsAtPeriodEnd: false,
    },
  };
}

function discoveryFixture() {
  const requests: { provider: string; request: MembershipListRequest }[] = [];
  const continuation = 'page/"next"?token=+&part=2';
  function paged(provider: string): MembershipBilling {
    return {
      ...adapter(provider),
      listMemberships(request) {
        return new Promise((resolve) => {
          requests.push({ provider, request });
          const first = provider === 'alpha' && request.cursor === null;
          if (first) {
            resolve({ memberships: [], cursor: continuation });
            return;
          }
          resolve({
            memberships: [
              { ...live(provider, 'shared-customer'), accountId: 'account' },
            ],
            cursor: null,
          });
        });
      },
    };
  }
  const providers = createMembershipProviders({
    all: [paged('alpha'), paged('beta')],
    checkout: 'beta',
  });
  const { discover } = membershipSource(providers);
  if (discover === undefined) throw new Error('missing membership discovery');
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
  const providers = createMembershipProviders({
    all: [
      {
        ...adapter('alpha'),
        readLiveMembership: (customerId) =>
          new Promise((resolve) => {
            resolve(live('alpha', customerId));
          }),
      },
      {
        ...adapter('beta'),
        readPaidCheckout: (sessionId) =>
          new Promise((resolve) => {
            resolve(
              sessionId === 'paid'
                ? { accountId: 'buyer', change: live('beta', 'alpha-customer') }
                : null
            );
          }),
      },
    ],
    checkout: 'beta',
  });
  const memberships = membershipSource(providers);
  const checkouts = paidCheckoutSource(providers);
  const customerId = 'alpha-customer';
  expect(
    await memberships.readAuthoritative({ provider: 'alpha', customerId })
  ).toEqual(live('alpha', customerId));
  expect(
    await memberships.readAuthoritative({ provider: 'beta', customerId })
  ).toBeNull();
  await expect(
    memberships.readAuthoritative({ provider: 'unknown', customerId })
  ).rejects.toThrow("provider 'unknown' is not configured");
  expect(await checkouts.readAuthoritative('paid')).toEqual({
    accountId: 'buyer',
    change: live('beta', customerId),
  });
  expect(await checkouts.readAuthoritative('open')).toBeNull();
  expect(checkouts.discover).toBeUndefined();
});

test('without any configured providers discovery is empty and direct reads cannot claim absence of payment', async () => {
  const memberships = membershipSource(null);
  expect(await memberships.discover?.(null)).toEqual({ keys: [], next: null });
  await expect(
    memberships.readAuthoritative({ provider: 'alpha', customerId: 'customer' })
  ).rejects.toThrow('not configured');
  await expect(
    paidCheckoutSource(null).readAuthoritative('paid')
  ).rejects.toThrow('no checkout provider');
});
