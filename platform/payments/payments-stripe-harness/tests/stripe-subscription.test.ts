import { describe, expect, test } from 'bun:test';
import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import type { SubscriptionStatus } from '@platform/payments-shared/subscription';
import { StripeTestMode } from '@platform/payments-stripe-harness/stripe-test-mode';
import { createStripeSubscriptionBilling } from '@platform/payments-stripe-server/stripe-subscription';
import { subscriptionStatusOf } from '@platform/payments-stripe-shared/subscription-status';

const offer: SubscriptionOffer = {
  product: {
    catalogProductId: 'subscription',
    name: 'Unlimited',
    description: 'Test product',
  },
  prices: {
    subscription_monthly: {
      key: 'subscription_monthly',
      catalogPriceId: 'subscription_monthly',
      unitAmount: 700,
      currency: 'usd',
      interval: 'month',
      trialPeriodDays: 7,
      currencyOptions: { inr: { unitAmount: 29_900 } },
    },
    subscription_yearly: {
      key: 'subscription_yearly',
      catalogPriceId: 'subscription_yearly',
      unitAmount: 6000,
      currency: 'usd',
      interval: 'year',
      trialPeriodDays: 7,
      currencyOptions: { inr: { unitAmount: 499_00 } },
    },
  },
  defaultPriceKey: 'subscription_monthly',
  switchablePriceKeys: ['subscription_monthly', 'subscription_yearly'],
  portal: {
    defaultReturnUrlPath: '/more/billing',
    businessProfileHeadline: 'Acme Unlimited',
    cancellationReasons: ['too_expensive', 'other'],
  },
  callbackPath: '/api/billing/callback',
  callbackDescription: 'Acme subscription callbacks',
};

describe('subscriptionStatusOf', () => {
  test('maps every Stripe subscription status onto ours', () => {
    const cases: ReadonlyArray<readonly [string, SubscriptionStatus]> = [
      ['incomplete', 'incomplete'],
      ['trialing', 'trialing'],
      ['active', 'active'],
      ['past_due', 'delinquent'],
      ['canceled', 'ended'],
      ['unpaid', 'ended'],
      ['incomplete_expired', 'ended'],
      ['paused', 'ended'],
    ];
    for (const [stripeStatus, expected] of cases) {
      expect(subscriptionStatusOf(stripeStatus)).toBe(expected);
    }
  });

  test('an unknown status fails closed to ended', () => {
    expect(subscriptionStatusOf('mystery_status')).toBe('ended');
  });
});

const RETURN_URL = 'https://app.test/return';

async function openAdapter(
  options: { readonly seeded?: boolean; readonly webhookSecret?: null } = {}
) {
  const stripe = new StripeTestMode({ nowMs: 1_800_000_000_000 });
  if (options.seeded !== false) {
    await stripe.seedPrices(
      Object.values(offer.prices).map((spec) => spec.catalogPriceId)
    );
  }
  const billing = createStripeSubscriptionBilling({
    secretKey: stripe.secretKey,
    webhookSecret: options.webhookSecret === null ? null : stripe.webhookSecret,
    offer,
    now: () => stripe.now(),
    transport: { origin: stripe.origin, fetch: stripe.fetch },
  });
  return { stripe, billing };
}

describe('StripeSubscriptionBilling', () => {
  test('a paid checkout is a trialing subscription on the offer price, carrying the account', async () => {
    const { stripe, billing } = await openAdapter();
    const result = await billing.startCheckout({
      accountId: 'acct-1',
      customerId: null,
      email: 'person@people.test',
      returnUrl: RETURN_URL,
    });
    if (result.kind !== 'checkout') throw new Error(result.kind);
    const customer = await stripe.stripe.customers.retrieve(result.customerId);
    expect(customer.deleted).toBeUndefined();
    if (customer.deleted === true) throw new Error('unreachable');
    expect(customer.email).toBe('person@people.test');
    expect(customer.metadata).toEqual({ accountId: 'acct-1' });

    const [session] = (await stripe.stripe.checkout.sessions.list()).data;
    expect(session?.url).toBe(result.url);
    expect(session?.client_reference_id).toBe('acct-1');
    await stripe.completeCheckout(session?.id ?? '');

    const [subscription] = (
      await stripe.stripe.subscriptions.list({ customer: result.customerId })
    ).data;
    expect(subscription?.status).toBe('trialing');
    expect(subscription?.metadata).toEqual({ accountId: 'acct-1' });
    expect(subscription?.items.data[0]?.price.lookup_key).toBe(
      'subscription_monthly'
    );
    expect(
      ((subscription?.trial_end ?? 0) - (subscription?.trial_start ?? 0)) /
        86_400
    ).toBe(7);
  });
});

describe('StripeSubscriptionBilling', () => {
  test('startCheckout reuses a supplied customer', async () => {
    const { stripe, billing } = await openAdapter();
    const existing = await stripe.stripe.customers.create({
      email: 'person@people.test',
    });
    const result = await billing.startCheckout({
      accountId: 'acct-1',
      customerId: existing.id,
      email: null,
      returnUrl: RETURN_URL,
    });
    if (result.kind !== 'checkout') throw new Error(result.kind);
    expect(result.customerId).toBe(existing.id);
    const customers = await stripe.stripe.customers.list();
    expect(customers.data.map((c) => c.id)).toEqual([existing.id]);
  });

  test('startCheckout throws when the offer price is missing upstream', async () => {
    const { stripe, billing } = await openAdapter({ seeded: false });
    const customer = await stripe.stripe.customers.create({});
    await expect(
      billing.startCheckout({
        accountId: 'acct-1',
        customerId: customer.id,
        email: null,
        returnUrl: RETURN_URL,
      })
    ).rejects.toThrow(
      'stripe: no active price for lookup key subscription_monthly'
    );
  });

  test('openPortal opens the hosted billing portal for the customer', async () => {
    const { stripe, billing } = await openAdapter();
    const customer = await stripe.stripe.customers.create({});
    const result = await billing.openPortal({
      accountId: 'acct-1',
      customerId: customer.id,
      returnUrl: RETURN_URL,
    });
    expect(result.url.startsWith(`${stripe.origin}/p/session/`)).toBe(true);
  });
});

describe('StripeSubscriptionBilling', () => {
  test('readCallback is unverified without a signing secret', async () => {
    const { stripe, billing } = await openAdapter({ webhookSecret: null });
    const result = await billing.readCallback(
      await stripe.signed({
        rawBody: '{}',
        timestampS: Math.floor(stripe.now() / 1000),
      })
    );
    expect(result.kind).toBe('unverified');
  });

  test('readCallback reports customer credit in cents, never a debt', async () => {
    const { stripe, billing } = await openAdapter();
    const result = await billing.startCheckout({
      accountId: 'acct-1',
      customerId: null,
      email: 'person@people.test',
      returnUrl: RETURN_URL,
    });
    if (result.kind !== 'checkout') throw new Error(result.kind);
    const [session] = (await stripe.stripe.checkout.sessions.list()).data;
    await stripe.completeCheckout(session?.id ?? '');
    const [subscription] = (
      await stripe.stripe.subscriptions.list({ customer: result.customerId })
    ).data;
    const event = stripe.lastSent(
      'customer.subscription.created',
      subscription?.id ?? ''
    );
    const read = async (): Promise<
      Awaited<ReturnType<typeof billing.readCallback>>
    > =>
      await billing.readCallback(
        await stripe.signed({
          rawBody: event.body,
          timestampS: Math.floor(stripe.now() / 1000),
        })
      );
    await stripe.stripe.customers.createBalanceTransaction(result.customerId, {
      amount: -5300,
      currency: 'usd',
    });
    expect(await read()).toMatchObject({
      kind: 'subscription',
      creditCents: 5300,
    });
    await stripe.stripe.customers.createBalanceTransaction(result.customerId, {
      amount: 5700,
      currency: 'usd',
    });
    expect(await read()).toMatchObject({
      kind: 'subscription',
      creditCents: 0,
    });
  });
});

describe('StripeSubscriptionBilling', () => {
  test('readCallback ignores an unrelated event type', async () => {
    const { stripe, billing } = await openAdapter();
    const customer = await stripe.stripe.customers.create({});
    const result = await billing.readCallback(
      await stripe.signed({
        rawBody: stripe.lastSent('customer.created', customer.id).body,
        timestampS: Math.floor(stripe.now() / 1000),
      })
    );
    expect(result.kind).toBe('ignored');
  });
});

describe('StripeSubscriptionBilling without a signing secret', () => {
  test('without a signing secret, a callback is confirmed by reading the event from Stripe', async () => {
    // regression: billing-stripe-callbacks-all-refused-without-signing-secret
    const { stripe, billing } = await openAdapter({ webhookSecret: null });
    const customer = await stripe.stripe.customers.create({});
    await stripe.stripe.paymentIntents.create({
      amount: 700,
      currency: 'usd',
      customer: customer.id,
      payment_method: 'pm_card_visa',
      confirm: true,
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
    });
    const [sent] = (
      await stripe.stripe.events.list({ type: 'charge.succeeded' })
    ).data;
    const eventId = sent?.id ?? '';
    const deliver = async (body: unknown) =>
      await billing.readCallback(
        await stripe.signed({
          rawBody: JSON.stringify(body),
          timestampS: Math.floor(stripe.now() / 1000),
        })
      );

    expect(
      await deliver({
        id: eventId,
        data: { object: { customer: 'cus_forged' } },
      })
    ).toEqual({
      kind: 'payments',
      provider: 'stripe',
      customerId: customer.id,
      paidAtMs: stripe.now(),
    });
    expect((await deliver({ id: 'evt_forged' })).kind).toBe('unverified');
    expect((await deliver({ id: '../charges' })).kind).toBe('unverified');

    stripe.down = true;
    await expect(deliver({ id: eventId })).rejects.toThrow(
      'Stripe unavailable'
    );
  });
});

describe('StripeTestMode', () => {
  test('a pinned subscription is listed under the customer it was pinned for', async () => {
    // regression: billing-stripe-test-mode-pins-subscription-without-customer
    const stripe = new StripeTestMode({ nowMs: 1_800_000_000_000 });
    await stripe.putSubscription({
      id: 'sub_mine',
      customer: 'cus_mine',
      status: 'active',
      cancelAtPeriodEnd: false,
      currentPeriodEndS: 1_800_086_400,
      endedAtS: null,
      lookupKey: 'subscription_monthly',
    });
    const listed = await stripe.stripe.subscriptions.list({
      customer: 'cus_mine',
      status: 'all',
    });
    expect(listed.data.map((subscription) => subscription.id)).toEqual([
      'sub_mine',
    ]);
  });
});

describe('StripeSubscriptionBilling without network retries', () => {
  test('a connection that fails is asked once and the failure surfaces at once', async () => {
    // regression: billing-stripe-sdk-retries-sleep-on-the-wall-clock
    let asked = 0;
    const billing = createStripeSubscriptionBilling({
      secretKey: 'sk_test_no_retries',
      webhookSecret: null,
      offer,
      now: () => 1_800_000_000_000,
      transport: {
        origin: 'http://stripe.test',
        maxNetworkRetries: 0,
        fetch: () => {
          asked += 1;
          return Promise.reject(new Error('connection reset'));
        },
      },
    });
    await expect(billing.readSubscription('sub_gone')).rejects.toThrow();
    expect(asked).toBe(1);
  });
});
