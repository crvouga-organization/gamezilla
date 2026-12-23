import { expect, test } from 'bun:test';
import { CONTRACT_OFFER } from '@pkgs/billing-root-shared-ts/contract-fixtures';
import type { PlusMembershipOffer } from '@pkgs/billing-root-shared-ts/offer';
import { createStripeMembershipBilling } from '@pkgs/billing-stripe-server-ts/stripe-membership';
import Stripe from 'stripe';

const NOW_MS = 1_800_000_000_000;
const WEBHOOK_SECRET = 'whsec_events';

const VERSIONED_OFFER: PlusMembershipOffer = {
  ...CONTRACT_OFFER,
  prices: {
    subscription_monthly: {
      key: 'subscription_monthly',
      catalogPriceId: 'subscription_monthly_v2',
      legacyCatalogPriceIds: ['subscription_monthly_v1'],
      version: '2',
      taxBehavior: 'exclusive',
      unitAmount: 900,
      currency: 'usd',
      interval: 'month',
      trialPeriodDays: 7,
      currencyOptions: { eur: { unitAmount: 850 } },
    },
    subscription_yearly: {
      key: 'subscription_yearly',
      catalogPriceId: 'subscription_yearly_v2',
      version: '2',
      taxBehavior: 'inclusive',
      unitAmount: 8400,
      currency: 'usd',
      interval: 'year',
      trialPeriodDays: 14,
      currencyOptions: { eur: { unitAmount: 7900 } },
    },
  },
  defaultPriceKey: 'subscription_monthly',
  switchablePriceKeys: ['subscription_monthly', 'subscription_yearly'],
};

async function signEvent(payload: Record<string, unknown>) {
  const rawBody = JSON.stringify(payload);
  const header = await Stripe.webhooks.generateTestHeaderStringAsync({
    payload: rawBody,
    secret: WEBHOOK_SECRET,
    timestamp: NOW_MS / 1000,
  });
  return {
    headers: new Headers({ 'stripe-signature': header }),
    rawBody,
  };
}

function requestUrl(input: string | URL | Request): URL {
  if (input instanceof URL) return input;
  return new URL(typeof input === 'string' ? input : input.url);
}

function setupCheckout(offer: PlusMembershipOffer = VERSIONED_OFFER) {
  const writes: {
    readonly path: string;
    readonly params: URLSearchParams;
  }[] = [];
  const billing = createStripeMembershipBilling({
    secretKey: 'sk_test_checkout',
    webhookSecret: WEBHOOK_SECRET,
    offer,
    now: () => NOW_MS,
    transport: {
      origin: 'http://stripe.checkout:12111',
      fetch: (input, init) =>
        new Promise((resolve) => {
          const url = requestUrl(input);
          const method = init?.method ?? 'GET';
          if (method === 'GET' && url.pathname === '/v1/prices') {
            const lookupKey = url.searchParams.get('lookup_keys[0]');
            resolve(
              Response.json({
                object: 'list',
                data: [{ id: `price_for_${String(lookupKey)}` }],
                has_more: false,
              })
            );
            return;
          }
          if (method === 'GET') {
            resolve(
              Response.json({ object: 'list', data: [], has_more: false })
            );
            return;
          }
          if (method === 'POST' && typeof init?.body === 'string') {
            writes.push({
              path: url.pathname,
              params: new URLSearchParams(init.body),
            });
            resolve(
              Response.json({
                id: 'cs_test_1',
                url: 'https://checkout.stripe.test/c/pay/cs_test_1',
              })
            );
            return;
          }
          throw new Error(`Unexpected Stripe call: ${method} ${url.pathname}`);
        }),
    },
  });
  return { billing, writes };
}

test('Stripe checkout selects priceKey, suppresses trial when trialEligible is false, enables automatic tax and promo codes', async () => {
  const { billing, writes } = setupCheckout();
  const result = await billing.startCheckout({
    accountId: 'acc_1',
    customerId: 'cus_1',
    email: 'alice@example.test',
    returnUrl: 'https://app.test/billing',
    priceKey: 'subscription_yearly',
    currency: 'eur',
    trialEligible: false,
  });
  expect(result).toEqual({
    kind: 'checkout',
    customerId: 'cus_1',
    url: 'https://checkout.stripe.test/c/pay/cs_test_1',
  });
  expect(writes).toHaveLength(1);
  const params = writes[0]?.params;
  expect(params?.get('line_items[0][price]')).toBe(
    'price_for_subscription_yearly_v2'
  );
  expect(params?.get('subscription_data[trial_period_days]')).toBeNull();
  expect(params?.get('allow_promotion_codes')).toBe('true');
  expect(params?.get('automatic_tax[enabled]')).toBe('true');
  expect(params?.get('customer_update[address]')).toBe('auto');
  expect(params?.get('currency')).toBe('eur');
});

test('Stripe checkout applies explicit promotionCode and keeps trial when eligible', async () => {
  const { billing, writes } = setupCheckout();
  await billing.startCheckout({
    accountId: 'acc_2',
    customerId: 'cus_2',
    email: 'bob@example.test',
    returnUrl: 'https://app.test/billing',
    promotionCode: 'promo_spring25',
  });
  const params = writes[0]?.params;
  expect(params?.get('line_items[0][price]')).toBe(
    'price_for_subscription_monthly_v2'
  );
  expect(params?.get('subscription_data[trial_period_days]')).toBe('7');
  expect(params?.get('discounts[0][promotion_code]')).toBe('promo_spring25');
  expect(params?.get('allow_promotion_codes')).toBeNull();
});

test('Stripe checkout omits automatic_tax when taxBehavior is unspecified', async () => {
  const { billing, writes } = setupCheckout(CONTRACT_OFFER);
  await billing.startCheckout({
    accountId: 'acc_3',
    customerId: 'cus_3',
    email: 'carol@example.test',
    returnUrl: 'https://app.test/billing',
  });
  const params = writes[0]?.params;
  expect(params?.get('automatic_tax[enabled]')).toBeNull();
  expect(params?.get('customer_update[address]')).toBe('auto');
});

test('Stripe resolves archived price without lookup_key via metadata.catalog_price_id and legacyCatalogPriceIds', async () => {
  const archivedSub = {
    id: 'sub_legacy',
    object: 'subscription',
    customer: 'cus_legacy',
    status: 'active',
    current_period_end: NOW_MS / 1000 + 86_400,
    items: {
      object: 'list',
      data: [
        {
          id: 'si_legacy',
          price: {
            id: 'price_v1_archived',
            lookup_key: null,
            currency: 'EUR',
            unit_amount: 650,
            metadata: {
              catalog_price_id: 'subscription_monthly_v1',
              price_version: '1',
            },
          },
        },
      ],
    },
  };
  const billing = createStripeMembershipBilling({
    secretKey: 'sk_test_archived',
    webhookSecret: WEBHOOK_SECRET,
    offer: VERSIONED_OFFER,
    now: () => NOW_MS,
    transport: {
      origin: 'http://stripe.archived:12111',
      fetch: (input) =>
        new Promise((resolve) => {
          const path = requestUrl(input).pathname;
          if (path === '/v1/subscriptions/sub_legacy') {
            resolve(Response.json(archivedSub));
            return;
          }
          resolve(
            Response.json({
              id: 'cus_legacy',
              object: 'customer',
              balance: 0,
            })
          );
        }),
    },
  });
  const change = await billing.readMembership('sub_legacy');
  expect(change).toMatchObject({
    subscriptionId: 'sub_legacy',
    offerPriceKey: 'subscription_monthly',
    currency: 'eur',
    unitAmountMinor: 650,
    priceVersion: '1',
    providerPriceId: 'price_v1_archived',
  });
});

const DISPUTE_SUBSCRIPTION = {
  id: 'sub_dispute',
  object: 'subscription',
  customer: 'cus_dispute',
  status: 'past_due',
  current_period_end: NOW_MS / 1000 + 86_400,
  items: {
    object: 'list',
    data: [
      {
        id: 'si_dispute',
        price: {
          id: 'price_v2',
          lookup_key: 'subscription_monthly_v2',
          currency: 'usd',
          unit_amount: 900,
          metadata: {
            catalog_price_id: 'subscription_monthly_v2',
            price_version: '2',
          },
        },
      },
    ],
  },
};

function setupCallbackBilling() {
  const routes: Readonly<Record<string, unknown>> = {
    '/v1/subscriptions/sub_dispute': DISPUTE_SUBSCRIPTION,
    '/v1/customers/cus_dispute': {
      id: 'cus_dispute',
      object: 'customer',
      balance: 0,
    },
    '/v1/invoice_payments': {
      object: 'list',
      data: [{ invoice: 'in_dispute' }],
      has_more: false,
    },
    '/v1/invoices/in_dispute': {
      id: 'in_dispute',
      object: 'invoice',
      parent: { subscription_details: { subscription: 'sub_dispute' } },
    },
  };
  return createStripeMembershipBilling({
    secretKey: 'sk_test_cb',
    webhookSecret: WEBHOOK_SECRET,
    offer: VERSIONED_OFFER,
    now: () => NOW_MS,
    transport: {
      origin: 'http://stripe.cb:12111',
      fetch: (input) =>
        new Promise((resolve) => {
          const path = requestUrl(input).pathname;
          const body = routes[path];
          if (body === undefined) throw new Error(`Unexpected path: ${path}`);
          resolve(Response.json(body));
        }),
    },
  });
}

test('Stripe invoice.payment_failed re-reads authoritative subscription state', async () => {
  const billing = setupCallbackBilling();
  const callback = await signEvent({
    id: 'evt_inv_failed',
    object: 'event',
    type: 'invoice.payment_failed',
    created: NOW_MS / 1000,
    data: {
      object: {
        id: 'in_failed',
        object: 'invoice',
        parent: {
          subscription_details: { subscription: 'sub_dispute' },
        },
      },
    },
  });
  const result = await billing.readCallback(callback);
  expect(result).toMatchObject({
    kind: 'membership',
    subscriptionId: 'sub_dispute',
    offerPriceKey: 'subscription_monthly',
    membership: { status: 'delinquent' },
  });
});

test('Stripe charge.dispute.created sets disputedAtMs and charge.dispute.closed clears it when won', async () => {
  const billing = setupCallbackBilling();
  const disputeCreatedS = NOW_MS / 1000 - 300;
  const createdEvent = await signEvent({
    id: 'evt_disp_created',
    object: 'event',
    type: 'charge.dispute.created',
    created: NOW_MS / 1000,
    data: {
      object: {
        id: 'dp_1',
        object: 'dispute',
        payment_intent: 'pi_dispute',
        created: disputeCreatedS,
        status: 'needs_response',
      },
    },
  });
  expect(await billing.readCallback(createdEvent)).toMatchObject({
    kind: 'membership',
    subscriptionId: 'sub_dispute',
    disputedAtMs: disputeCreatedS * 1000,
  });

  const wonEvent = await signEvent({
    id: 'evt_disp_won',
    object: 'event',
    type: 'charge.dispute.closed',
    created: NOW_MS / 1000,
    data: {
      object: {
        id: 'dp_1',
        object: 'dispute',
        payment_intent: 'pi_dispute',
        created: disputeCreatedS,
        status: 'won',
      },
    },
  });
  expect(await billing.readCallback(wonEvent)).toMatchObject({
    kind: 'membership',
    subscriptionId: 'sub_dispute',
    disputedAtMs: null,
  });
});
