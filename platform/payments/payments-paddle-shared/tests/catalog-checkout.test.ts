import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { PADDLE_CALLBACK_EVENTS } from '@platform/payments-paddle-shared/callback-events';
import {
  paddlePriceBody,
  reconcilePaddleOffer,
} from '@platform/payments-paddle-shared/offer-reconcile';
import { PaddleApi } from '@platform/payments-paddle-shared/paddle-api';
import { PaddleSubscriptionBilling } from '@platform/payments-paddle-shared/paddle-subscription';
import { isRecord } from '@platform/payments-paddle-shared/value-guards';
import {
  CONTRACT_NOW_MS,
  CONTRACT_OFFER,
} from '@platform/payments-shared/contract-fixtures';
import type { OfferPriceSpec } from '@platform/payments-shared/offer';

const origin = 'https://paddle.test';
const context = { callbackUrl: 'https://app.test/callback' };
const monthly: OfferPriceSpec = {
  key: 'monthly',
  catalogPriceId: 'monthly',
  unitAmount: 700,
  currency: 'usd',
  interval: 'month',
  trialPeriodDays: 7,
  currencyOptions: { gbp: { unitAmount: 570 }, ngn: { unitAmount: 6600 } },
};
const offer = {
  ...CONTRACT_OFFER,
  prices: { monthly },
  defaultPriceKey: 'monthly',
  switchablePriceKeys: ['monthly'],
};
const product = {
  id: 'pro_1',
  status: 'active',
  name: offer.product.name,
  description: offer.product.description,
  tax_category: 'standard',
  custom_data: { catalog_product_id: 'subscription' },
};
const price = {
  id: 'pri_1',
  status: 'active',
  product_id: product.id,
  ...paddlePriceBody(offer, monthly).body,
};
const destination = {
  id: 'ntf_1',
  active: true,
  destination: context.callbackUrl,
  type: 'url',
  description: offer.callbackDescription,
  subscribed_events: [...PADDLE_CALLBACK_EVENTS]
    .reverse()
    .map((name) => ({ name })),
};
type Catalog = { products: unknown[]; prices: unknown[]; settings: unknown[] };
function catalog(overrides: Partial<Catalog> = {}) {
  const rows: Record<string, unknown[]> = {
    '/products': overrides.products ?? [product],
    '/prices': overrides.prices ?? [price],
    '/notification-settings': overrides.settings ?? [destination],
  };
  const writes: { route: string; body: unknown }[] = [];
  const api = new PaddleApi({
    origin,
    apiKey: 'fixture',
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (init?.method === 'GET') {
        if (path === '/notification-settings' && !new URL(String(url)).search) {
          return Response.json({
            data: [
              {
                ...destination,
                id: 'other',
                description: 'unrelated',
                destination: 'https://other.test/notify',
              },
            ],
            meta: {
              pagination: {
                has_more: true,
                next: origin + path + '?after=other',
              },
            },
          });
        }
        return Response.json({ data: rows[path] });
      }
      const body = JSON.parse(String(init?.body));
      if (!isRecord(body)) throw new Error('Expected request object');
      writes.push({ route: init?.method + ' ' + path, body });
      return Response.json({
        data: { ...body, id: 'created', active: true, status: 'active' },
      });
    },
  });
  return {
    writes,
    run: () => reconcilePaddleOffer(api, offer, context, createNoopLogger()),
  };
}

test('a fresh Paddle catalog publishes local prices, callback events and fallback currencies', async () => {
  const f = catalog({ products: [], prices: [], settings: [] });
  expect(await f.run()).toMatchObject({
    productId: 'created',
    prices: [{ key: 'monthly', priceId: 'created' }],
    notificationSettingId: 'created',
    unpricedCurrencies: ['ngn'],
  });
  expect(f.writes).toMatchObject([
    {
      route: 'POST /products',
      body: {
        tax_category: 'standard',
        custom_data: { catalog_product_id: 'subscription' },
      },
    },
    {
      route: 'POST /prices',
      body: {
        product_id: 'created',
        billing_cycle: { interval: 'month', frequency: 1 },
        unit_price: { currency_code: 'USD', amount: '700' },
        unit_price_overrides: [
          {
            country_codes: ['GB'],
            unit_price: { currency_code: 'GBP', amount: '570' },
          },
        ],
      },
    },
    {
      route: 'POST /notification-settings',
      body: {
        destination: context.callbackUrl,
        subscribed_events: [...PADDLE_CALLBACK_EVENTS].sort(),
      },
    },
  ]);
});

test('wire object key order never causes a live Paddle price to be archived or patched', async () => {
  const f = catalog({
    prices: [
      {
        ...price,
        billing_cycle: { frequency: 1, interval: 'month' },
        unit_price: { currency_code: 'USD', amount: '700' },
      },
    ],
  });
  expect((await f.run()).prices).toEqual([
    { key: 'monthly', priceId: 'pri_1' },
  ]);
  expect(f.writes).toEqual([]);
});

test('seven weeks is distinct from seven days and requires a trial correction in place', async () => {
  const f = catalog({
    prices: [{ ...price, trial_period: { interval: 'week', frequency: 7 } }],
  });
  await f.run();
  expect(f.writes).toMatchObject([
    {
      route: 'PATCH /prices/pri_1',
      body: { trial_period: { interval: 'day', frequency: 7 } },
    },
  ]);
});

test('cycle replacement, product description repair and disabled callback repair are distinct writes', async () => {
  const f = catalog({
    products: [{ ...product, description: 'old' }],
    prices: [{ ...price, billing_cycle: { interval: 'month', frequency: 2 } }],
    settings: [
      { ...destination, active: false, destination: 'https://old.test/notify' },
    ],
  });
  await f.run();
  expect(f.writes).toMatchObject([
    {
      route: 'PATCH /products/pro_1',
      body: { description: product.description },
    },
    { route: 'PATCH /prices/pri_1', body: { status: 'archived' } },
    {
      route: 'POST /prices',
      body: { billing_cycle: { interval: 'month', frequency: 1 } },
    },
    {
      route: 'PATCH /notification-settings/ntf_1',
      body: { active: true, destination: context.callbackUrl },
    },
  ]);
});

test('reconciliation refuses prices belonging to another product and ambiguous catalog keys', async () => {
  for (const overrides of [
    { prices: [{ ...price, product_id: 'other' }] },
    {
      prices: [
        { ...price, billing_cycle: { frequency: '1', interval: 'month' } },
      ],
    },
    { prices: [{ ...price, unit_price_overrides: [null] }] },
    { prices: [price, { ...price, id: 'pri_2' }] },
    { products: [product, { ...product, id: 'pro_2' }] },
  ]) {
    const f = catalog(overrides);
    await expect(f.run()).rejects.toThrow('paddle:');
    expect(f.writes).toEqual([]);
  }
});

const customer = {
  id: 'ctm_1',
  email: 'alice@example.test',
  custom_data: { account_id: 'alice' },
};
const input = {
  accountId: 'alice',
  customerId: customer.id,
  email: customer.email,
  returnUrl: 'https://app.test/billing',
};
const ready = {
  id: 'txn_1',
  items: [{ price, quantity: 1 }],
  status: 'ready',
  customer_id: customer.id,
  checkout: { url: 'https://pay.test/txn_1' },
};
const live = {
  id: 'sub_1',
  customer_id: customer.id,
  status: 'active',
  items: [{ price }],
};
type Checkout = {
  existing: unknown[];
  ready: unknown[];
  prices: unknown[];
  subscriptions: unknown[];
  created: unknown;
  checkoutUrl: string;
};
function checkout(options: Partial<Checkout> = {}) {
  const reads: Record<string, unknown> = {
    'GET /customers': options.existing,
    'GET /subscriptions': options.subscriptions ?? [],
    'GET /prices': options.prices ?? [price],
    'GET /transactions': options.ready ?? [],
  };
  const writes: { route: string; body: unknown }[] = [];
  const billing = new PaddleSubscriptionBilling({
    origin,
    apiKey: 'fixture',
    webhookSecret: null,
    offer,
    now: () => CONTRACT_NOW_MS,
    checkoutUrl: options.checkoutUrl ?? null,
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname;
      const route = init?.method + ' ' + path;
      if (init?.method !== 'GET')
        writes.push({ route, body: JSON.parse(String(init?.body)) });
      if (Object.hasOwn(reads, route))
        return Response.json({ data: reads[route] });
      switch (route) {
        case 'POST /customers':
          return options.existing
            ? Response.json(
                { error: { code: 'customer_already_exists' } },
                { status: 409 }
              )
            : Response.json({ data: customer });
        case 'POST /transactions':
          return Response.json({ data: options.created ?? ready });
        case 'PATCH /transactions/txn_1':
        case 'PATCH /transactions/txn_2':
          return Response.json({ data: {} });
        default:
          throw new Error('Unexpected request ' + route);
      }
    },
  });
  return { billing, writes };
}

test('a first checkout binds customer and transaction to the account and preserves hosted URL options', async () => {
  const f = checkout({ checkoutUrl: 'https://pay.test/c?locale=en' });
  expect(await f.billing.startCheckout({ ...input, customerId: null })).toEqual(
    {
      kind: 'checkout',
      customerId: 'ctm_1',
      url: 'https://pay.test/c?locale=en&transaction_id=txn_1',
    }
  );
  expect(f.writes).toEqual([
    {
      route: 'POST /customers',
      body: { email: customer.email, custom_data: { account_id: 'alice' } },
    },
    {
      route: 'POST /transactions',
      body: {
        items: [{ price_id: 'pri_1', quantity: 1 }],
        customer_id: 'ctm_1',
        collection_mode: 'automatic',
        custom_data: { account_id: 'alice' },
      },
    },
  ]);
});

test('a recovered customer with live subscription must never receive another checkout', async () => {
  const f = checkout({ existing: [customer], subscriptions: [live] });
  expect(
    await f.billing.startCheckout({ ...input, customerId: null })
  ).toMatchObject({
    kind: 'live_subscription',
    customerId: 'ctm_1',
    change: { subscriptionId: 'sub_1' },
  });
  expect(f.writes.map((x) => x.route)).toEqual(['POST /customers']);
});

test('live subscription selection is independent of response order and refuses duplicate records', async () => {
  const past = { ...live, id: 'sub_past', status: 'past_due' };
  const trial = { ...live, id: 'sub_trial', status: 'trialing' };
  const ended = { ...live, id: 'sub_ended', status: 'canceled' };
  for (const subscriptions of [
    [ended, past, trial, live],
    [live, trial, past, ended],
  ]) {
    const f = checkout({ subscriptions, existing: [customer] });
    expect(
      await f.billing.startCheckout({ ...input, customerId: null })
    ).toMatchObject({
      kind: 'live_subscription',
      change: { subscriptionId: live.id, subscription: { status: 'active' } },
    });
    expect(f.writes.map((write) => write.route)).toEqual(['POST /customers']);
  }
  const duplicated = checkout({
    subscriptions: [live, { ...live, status: 'past_due' }],
  });
  await expect(duplicated.billing.startCheckout(input)).rejects.toThrow(
    'duplicate'
  );
  expect(duplicated.writes).toEqual([]);
});

test('email conflict resolution refuses ambiguous, unrelated and differently owned customers', async () => {
  for (const existing of [
    [customer, { ...customer, id: 'another' }],
    [{ ...customer, email: 'other@example.test' }],
    [{ ...customer, custom_data: { account_id: 'bob' } }],
    [{ ...customer, custom_data: null }],
    [],
  ]) {
    const f = checkout({ existing });
    await expect(
      f.billing.startCheckout({ ...input, customerId: null })
    ).rejects.toThrow('paddle:');
    expect(f.writes.map((x) => x.route)).toEqual(['POST /customers']);
  }
});

test('ready checkout replay reuses one transaction and cancels only redundant transactions', async () => {
  const f = checkout({ ready: [{ ...ready, id: 'txn_2' }, ready] });
  expect(await f.billing.startCheckout(input)).toEqual({
    kind: 'checkout',
    customerId: 'ctm_1',
    url: ready.checkout.url,
  });
  expect(f.writes).toEqual([
    { route: 'PATCH /transactions/txn_2', body: { status: 'canceled' } },
  ]);
});

test('checkout rejects unreadable or ambiguous charges before reusing or canceling any transaction', async () => {
  for (const items of [
    undefined,
    [],
    [{ quantity: 1 }],
    [{ quantity: 2, price }],
    [...ready.items, ...ready.items],
    [{ quantity: 1, price: { ...price, custom_data: null } }],
  ]) {
    const unverified = { ...ready, id: 'txn_2', items };
    const f = checkout({ ready: [ready, unverified] });
    await expect(f.billing.startCheckout(input)).rejects.toThrow('paddle:');
    expect(f.writes).toEqual([]);
    const fresh = checkout({ created: unverified });
    await expect(fresh.billing.startCheckout(input)).rejects.toThrow('paddle:');
    expect(fresh.writes.map(({ route }) => route)).toEqual([
      'POST /transactions',
    ]);
  }
});

test('a newly created transaction cannot substitute another plan', async () => {
  const wrongPrice = {
    ...price,
    custom_data: { catalog_price_id: 'another_plan' },
  };
  const f = checkout({
    created: { ...ready, items: [{ quantity: 1, price: wrongPrice }] },
  });
  await expect(f.billing.startCheckout(input)).rejects.toThrow('paddle:');
  expect(f.writes.map(({ route }) => route)).toEqual(['POST /transactions']);
});

test('substituted, repeated and completed transactions cannot be reused or canceled as ready', async () => {
  for (const rows of [
    [{ ...ready, customer_id: 'other' }],
    [ready, ready],
    [{ ...ready, status: 'completed' }],
  ]) {
    const f = checkout({ ready: rows });
    await expect(f.billing.startCheckout(input)).rejects.toThrow('paddle:');
    await expect(f.billing.closeCheckouts(input.customerId)).rejects.toThrow(
      'paddle:'
    );
    expect(f.writes).toEqual([]);
  }
});

test('an unverified transaction cannot be reused, canceled or returned through a hosted checkout', async () => {
  for (const row of [
    { id: 'txn_2' },
    { id: 'txn_2', status: 'ready', checkout: ready.checkout },
    { id: 'txn_2', customer_id: customer.id, checkout: ready.checkout },
  ]) {
    const listing = checkout({ ready: [ready, row] });
    await expect(listing.billing.startCheckout(input)).rejects.toThrow(
      'paddle:'
    );
    await expect(
      listing.billing.closeCheckouts(input.customerId)
    ).rejects.toThrow('paddle:');
    expect(listing.writes).toEqual([]);
    const creation = checkout({
      created: row,
      checkoutUrl: 'https://pay.test/c',
    });
    await expect(creation.billing.startCheckout(input)).rejects.toThrow(
      'paddle:'
    );
    expect(creation.writes.map((write) => write.route)).toEqual([
      'POST /transactions',
    ]);
  }
});

test('duplicate, inactive and missing checkout prices block writes before charging', async () => {
  for (const prices of [
    [price, { ...price, id: 'pri_2' }],
    [{ ...price, status: 'archived' }],
    [],
  ]) {
    const f = checkout({ prices });
    await expect(f.billing.startCheckout(input)).rejects.toThrow('paddle:');
    expect(f.writes).toEqual([]);
  }
});

test('a creation response cannot substitute another customer or a transaction without a checkout URL', async () => {
  for (const created of [
    { ...ready, customer_id: 'other' },
    { ...ready, checkout: null },
  ]) {
    const f = checkout({ created });
    await expect(f.billing.startCheckout(input)).rejects.toThrow('paddle:');
    expect(f.writes.map((x) => x.route)).toEqual(['POST /transactions']);
  }
});

test('a listing cursor advances across filtered rows and rejects stale or incomplete pages', async () => {
  const request = {
    customerId: customer.id,
    limit: 2,
    cursor: 'sub_0',
    endedSinceMs: null,
  };
  function listing(data: unknown[], has_more: unknown) {
    const provider = new PaddleSubscriptionBilling({
      origin,
      apiKey: 'fixture',
      webhookSecret: null,
      offer,
      now: () => CONTRACT_NOW_MS,
      fetch: async () =>
        Response.json({ data, meta: { pagination: { has_more } } }),
    });
    return provider.listSubscriptions(request);
  }
  const ended = { ...live, id: 'sub_2', status: 'canceled' };
  expect(await listing([live, ended], true)).toMatchObject({
    subscriptions: [{ subscriptionId: 'sub_1' }],
    cursor: 'sub_2',
  });
  expect(await listing([], false)).toEqual({ subscriptions: [], cursor: null });
  await expect(listing([], true)).rejects.toThrow('paddle:');
  await expect(listing([live], 'true')).rejects.toThrow('paddle:');
  await expect(listing([{ ...live, id: 'sub_0' }], true)).rejects.toThrow(
    'paddle:'
  );
  await expect(listing([ended, live], true)).rejects.toThrow('paddle:');
  await expect(listing([live, live], false)).rejects.toThrow('paddle:');
});
