import { expect, test } from 'bun:test';
import { PADDLE_CALLBACK_EVENTS } from '@pkgs/billing-paddle-shared-ts/callback-events';
import {
  paddlePriceBody,
  reconcilePaddleOffer,
} from '@pkgs/billing-paddle-shared-ts/offer-reconcile';
import { PaddleApi } from '@pkgs/billing-paddle-shared-ts/paddle-api';
import { isRecord } from '@pkgs/billing-paddle-shared-ts/paddle-guards';
import { PaddleMembershipBilling } from '@pkgs/billing-paddle-shared-ts/paddle-membership';
import { paddlePriceFields } from '@pkgs/billing-paddle-shared-ts/paddle-subscription-fields';
import {
  CONTRACT_NOW_MS,
  CONTRACT_OFFER,
} from '@pkgs/billing-root-shared-ts/contract-fixtures';
import type { OfferPriceSpec } from '@pkgs/billing-root-shared-ts/offer';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';

const origin = 'https://paddle.test';
const context = { callbackUrl: 'https://app.test/callback' };
const monthly: OfferPriceSpec = {
  key: 'monthly',
  catalogPriceId: 'monthly',
  version: '2',
  unitAmount: 700,
  currency: 'usd',
  interval: 'month',
  trialPeriodDays: 7,
  currencyOptions: { gbp: { unitAmount: 570 }, ngn: { unitAmount: 6600 } },
};
const yearly: OfferPriceSpec = {
  key: 'yearly',
  catalogPriceId: 'yearly',
  version: '2',
  unitAmount: 6000,
  currency: 'usd',
  interval: 'year',
  trialPeriodDays: 14,
  currencyOptions: {},
};
const offer = {
  ...CONTRACT_OFFER,
  prices: { monthly, yearly },
  defaultPriceKey: 'monthly',
  switchablePriceKeys: ['monthly', 'yearly'],
};
const product = {
  id: 'pro_1',
  status: 'active',
  name: offer.product.name,
  description: offer.product.description,
  tax_category: 'standard',
  custom_data: { catalog_product_id: 'subscription' },
};
const monthlyPrice = {
  id: 'pri_monthly',
  status: 'active',
  product_id: product.id,
  ...paddlePriceBody(offer, monthly).body,
};
const yearlyPrice = {
  id: 'pri_yearly',
  status: 'active',
  product_id: product.id,
  ...paddlePriceBody(offer, yearly).body,
};
const destination = {
  id: 'ntf_1',
  active: true,
  destination: context.callbackUrl,
  type: 'url',
  description: offer.callbackDescription,
  subscribed_events: [...PADDLE_CALLBACK_EVENTS].map((name) => ({ name })),
};

function requestUrl(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function requestBody(body: BodyInit | null | undefined): string {
  if (typeof body !== 'string') throw new Error('Expected string body');
  return body;
}

function setupReconcile(livePrices: readonly unknown[]) {
  const writes: { route: string; body: unknown }[] = [];
  const api = new PaddleApi({
    origin,
    apiKey: 'fixture',
    fetch: (url, init) =>
      new Promise((resolve) => {
        const path = new URL(requestUrl(url)).pathname;
        if (init?.method === 'GET') {
          const rows: Readonly<Record<string, readonly unknown[]>> = {
            '/products': [product],
            '/prices': livePrices,
            '/notification-settings': [destination],
          };
          resolve(Response.json({ data: rows[path] ?? [] }));
          return;
        }
        const body: unknown = JSON.parse(requestBody(init?.body));
        if (!isRecord(body)) throw new Error('Expected request object');
        writes.push({ route: `${init?.method} ${path}`, body });
        resolve(
          Response.json({
            data: { ...body, id: 'pri_new', active: true, status: 'active' },
          })
        );
      }),
  });
  return {
    writes,
    run: () =>
      reconcilePaddleOffer(
        api,
        { ...offer, prices: { monthly }, switchablePriceKeys: ['monthly'] },
        context,
        createNoopLogger()
      ),
  };
}

test('Paddle archives old price and creates a new versioned price when unit_price changes', async () => {
  const f = setupReconcile([
    { ...monthlyPrice, unit_price: { amount: '600', currency_code: 'USD' } },
  ]);
  const result = await f.run();
  expect(result.unpricedCurrencies).toEqual(['ngn']);
  expect(f.writes).toMatchObject([
    { route: 'PATCH /prices/pri_monthly', body: { status: 'archived' } },
    {
      route: 'POST /prices',
      body: {
        unit_price: { amount: '700', currency_code: 'USD' },
        custom_data: { catalog_price_id: 'monthly', price_version: '2' },
      },
    },
  ]);
});

test('Paddle archives old price and creates a new versioned price when unit_price_overrides change', async () => {
  const f = setupReconcile([
    {
      ...monthlyPrice,
      unit_price_overrides: [
        {
          country_codes: ['GB'],
          unit_price: { amount: '500', currency_code: 'GBP' },
        },
      ],
    },
  ]);
  const result = await f.run();
  expect(result.unpricedCurrencies).toEqual(['ngn']);
  expect(f.writes).toMatchObject([
    { route: 'PATCH /prices/pri_monthly', body: { status: 'archived' } },
    {
      route: 'POST /prices',
      body: {
        unit_price_overrides: [
          {
            country_codes: ['GB'],
            unit_price: { amount: '570', currency_code: 'GBP' },
          },
        ],
        custom_data: { catalog_price_id: 'monthly', price_version: '2' },
      },
    },
  ]);
});

function createCheckoutBilling(
  writes: { route: string; body: unknown }[]
): PaddleMembershipBilling {
  return new PaddleMembershipBilling({
    origin,
    apiKey: 'fixture',
    webhookSecret: null,
    offer,
    now: () => CONTRACT_NOW_MS,
    fetch: (url, init) =>
      new Promise((resolve) => {
        const path = new URL(requestUrl(url)).pathname;
        const route = `${init?.method ?? 'GET'} ${path}`;
        if (init?.method !== 'GET') {
          writes.push({
            route,
            body: JSON.parse(requestBody(init?.body)),
          });
        }
        if (route === 'GET /prices') {
          resolve(Response.json({ data: [monthlyPrice, yearlyPrice] }));
          return;
        }
        if (route === 'POST /transactions') {
          resolve(
            Response.json({
              data: {
                id: 'txn_1',
                status: 'ready',
                customer_id: 'ctm_1',
                checkout: { url: 'https://pay.test/txn_1' },
              },
            })
          );
          return;
        }
        resolve(Response.json({ data: [] }));
      }),
  });
}

test('Paddle startCheckout supports priceKey selection and trialEligible=false suppression', async () => {
  const writes: { route: string; body: unknown }[] = [];
  const billing = createCheckoutBilling(writes);
  await billing.startCheckout({
    accountId: 'alice',
    customerId: 'ctm_1',
    email: 'alice@example.test',
    returnUrl: 'https://app.test/billing',
    priceKey: 'yearly',
    trialEligible: false,
  });
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    route: 'POST /transactions',
    body: {
      customer_id: 'ctm_1',
      items: [
        {
          quantity: 1,
          price: {
            product_id: product.id,
            unit_price: { amount: '6000', currency_code: 'USD' },
            trial_period: null,
            custom_data: { catalog_price_id: 'yearly', price_version: '2' },
          },
        },
      ],
    },
  });
});

test('Paddle readPaidCheckout resolves transaction -> subscription and populates price snapshot fields', async () => {
  const paidTxn = {
    id: 'txn_paid_1',
    customer_id: 'ctm_1',
    status: 'completed',
    subscription_id: 'sub_1',
    custom_data: { account_id: 'alice' },
    checkout: { url: null },
  };
  const liveSub = {
    id: 'sub_1',
    customer_id: 'ctm_1',
    status: 'active',
    items: [{ price: monthlyPrice }],
  };
  const billing = new PaddleMembershipBilling({
    origin,
    apiKey: 'fixture',
    webhookSecret: null,
    offer,
    now: () => CONTRACT_NOW_MS,
    fetch: (url) =>
      new Promise((resolve) => {
        const path = new URL(requestUrl(url)).pathname;
        if (path === '/transactions/txn_paid_1') {
          resolve(Response.json({ data: paidTxn }));
          return;
        }
        if (path === '/transactions/txn_missing') {
          resolve(
            Response.json({ error: { code: 'not_found' } }, { status: 404 })
          );
          return;
        }
        if (path === '/subscriptions/sub_1') {
          resolve(Response.json({ data: liveSub }));
          return;
        }
        throw new Error(`Unexpected request ${path}`);
      }),
  });
  expect(await billing.readPaidCheckout('txn_paid_1')).toMatchObject({
    accountId: 'alice',
    change: {
      provider: 'paddle',
      customerId: 'ctm_1',
      subscriptionId: 'sub_1',
      offerPriceKey: 'monthly',
      currency: 'usd',
      unitAmountMinor: 700,
      priceVersion: '2',
      providerPriceId: 'pri_monthly',
      membership: { status: 'active' },
    },
  });
  expect(await billing.readPaidCheckout('txn_missing')).toBeNull();
});

const EDGE_RESPONSES: Readonly<
  Record<string, { readonly status?: number; readonly body: unknown }>
> = {
  '/subscriptions': { body: { data: [] } },
  '/transactions': { body: { data: [] } },
  '/transactions/txn_id_changed': {
    body: {
      data: {
        id: 'txn_other',
        customer_id: 'ctm_1',
        status: 'completed',
        subscription_id: 'sub_1',
      },
    },
  },
  '/transactions/txn_boom': {
    status: 500,
    body: { error: { code: 'internal' } },
  },
  '/transactions/txn_unpaid': {
    body: {
      data: {
        id: 'txn_unpaid',
        customer_id: 'ctm_1',
        status: 'draft',
        subscription_id: 'sub_1',
      },
    },
  },
  '/transactions/txn_no_sub': {
    body: {
      data: {
        id: 'txn_no_sub',
        customer_id: 'ctm_1',
        status: 'completed',
        subscription_id: null,
      },
    },
  },
  '/transactions/txn_canceled_sub': {
    body: {
      data: {
        id: 'txn_canceled_sub',
        customer_id: 'ctm_1',
        status: 'completed',
        subscription_id: 'sub_canceled',
      },
    },
  },
  '/subscriptions/sub_canceled': {
    body: {
      data: {
        id: 'sub_canceled',
        customer_id: 'ctm_1',
        status: 'canceled',
        items: [],
      },
    },
  },
  '/transactions/txn_wrong_cust': {
    body: {
      data: {
        id: 'txn_wrong_cust',
        customer_id: 'ctm_1',
        status: 'completed',
        subscription_id: 'sub_other_cust',
      },
    },
  },
  '/subscriptions/sub_other_cust': {
    body: {
      data: {
        id: 'sub_other_cust',
        customer_id: 'ctm_2',
        status: 'active',
        items: [{ price: monthlyPrice }],
      },
    },
  },
};

function makeEdgeBilling(): PaddleMembershipBilling {
  return new PaddleMembershipBilling({
    origin,
    apiKey: 'fixture',
    webhookSecret: null,
    offer,
    now: () => CONTRACT_NOW_MS,
    fetch: (url) =>
      new Promise((resolve) => {
        const path = new URL(requestUrl(url)).pathname;
        const entry = EDGE_RESPONSES[path];
        if (!entry) throw new Error(`Unexpected request ${path}`);
        resolve(Response.json(entry.body, { status: entry.status ?? 200 }));
      }),
  });
}

test('Paddle startCheckout rejects unknown priceKey and readPaidCheckout handles edge cases', async () => {
  const billing = makeEdgeBilling();
  await expect(
    billing.startCheckout({
      accountId: 'alice',
      customerId: 'ctm_1',
      email: 'alice@example.test',
      returnUrl: 'https://app.test/billing',
      priceKey: 'unknown_plan',
    })
  ).rejects.toThrow('no offer price for key unknown_plan');

  await expect(billing.readPaidCheckout('txn_id_changed')).rejects.toThrow(
    'transaction identity changed'
  );
  await expect(billing.readPaidCheckout('txn_boom')).rejects.toThrow();
  expect(await billing.readPaidCheckout('txn_unpaid')).toBeNull();
  expect(await billing.readPaidCheckout('txn_no_sub')).toBeNull();
  expect(await billing.readPaidCheckout('txn_canceled_sub')).toBeNull();
  await expect(billing.readPaidCheckout('txn_wrong_cust')).rejects.toThrow(
    'transaction customer does not match subscription'
  );
});

test('paddlePriceFields omits missing or non-numeric price metadata', () => {
  const baseSub = {
    id: 'sub_empty',
    customer_id: 'ctm_1',
    status: 'active',
    custom_data: null,
    current_billing_period: null,
    scheduled_change: null,
    canceled_at: null,
    paused_at: null,
  };
  expect(paddlePriceFields({ ...baseSub, items: [] })).toEqual({});
  expect(
    paddlePriceFields({
      ...baseSub,
      id: 'sub_partial',
      items: [
        {
          status: 'active',
          price: {
            id: '',
            product_id: 'pro_1',
            description: 'Partial',
            name: null,
            status: 'active',
            billing_cycle: null,
            trial_period: null,
            unit_price: { amount: 'not-a-number', currency_code: '' },
            unit_price_overrides: [],
            custom_data: {},
          },
        },
      ],
    })
  ).toEqual({});
});
