import { expect, test } from 'bun:test';
import { CONTRACT_OFFER } from '@pkgs/billing-root-shared-ts/contract-fixtures';
import { STRIPE_MEMBERSHIP_CALLBACK_EVENT_TYPES } from '@pkgs/billing-stripe-shared-ts/callback-events';
import { membershipStatusOf } from '@pkgs/billing-stripe-shared-ts/membership-status';
import { reconcileStripeOffer } from '@pkgs/billing-stripe-shared-ts/offer-reconcile';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import Stripe from 'stripe';

const product = {
  id: 'prod_plus',
  created: 100,
  metadata: { catalog_product_id: 'subscription' },
  name: CONTRACT_OFFER.product.name,
  description: CONTRACT_OFFER.product.description,
};
const spec = {
  key: 'monthly',
  catalogPriceId: 'monthly',
  unitAmount: 700,
  currency: 'usd',
  interval: 'month',
  trialPeriodDays: 7,
  currencyOptions: { inr: { unitAmount: 29900 } },
} as const;
const offer = {
  ...CONTRACT_OFFER,
  prices: { monthly: spec },
  defaultPriceKey: 'monthly',
  switchablePriceKeys: ['monthly'],
};
const ctx = { callbackUrl: 'https://api.test/callback' };
const price = {
  id: 'price_paid',
  product: { id: product.id },
  lookup_key: spec.catalogPriceId,
  active: true,
  unit_amount: 700,
  currency: 'usd',
  recurring: { interval: 'month', interval_count: 1, trial_period_days: 7 },
  currency_options: { inr: { unit_amount: 29900 } },
};
const products = [{ product: product.id, prices: [price.id] }];
const portal = {
  id: 'portal_plus',
  metadata: { catalog_portal_configuration_id: 'default' },
  default_return_url: 'https://api.test/more/billing',
  features: {
    customer_update: { enabled: false },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_update: {
      enabled: true,
      default_allowed_updates: ['price'],
      proration_behavior: 'create_prorations',
      trial_update_behavior: 'continue_trial',
      products,
    },
    subscription_cancel: {
      enabled: true,
      mode: 'at_period_end',
      proration_behavior: 'none',
      cancellation_reason: {
        enabled: true,
        options: ['other', 'too_expensive'],
      },
    },
  },
};
const webhook = {
  id: 'we_plus',
  description: offer.callbackDescription,
  status: 'enabled',
  url: ctx.callbackUrl,
  enabled_events: [...STRIPE_MEMBERSHIP_CALLBACK_EVENT_TYPES].reverse(),
};

type State = {
  readonly detail?: unknown;
  readonly products?: readonly unknown[];
  readonly webhook?: unknown;
  readonly fresh?: boolean;
  readonly extraPrices?: readonly unknown[];
};
function handleMockStripeGet(
  path: string,
  lists: Map<string, readonly unknown[]>,
  state: State
): Response {
  if (path === '/v1/prices/price_paid')
    return Response.json(state.detail ?? price);
  const data = lists.get(path);
  if (!data) throw new Error('Unexpected Stripe read ' + path);
  return Response.json({
    object: 'list',
    has_more: false,
    data: state.fresh ? [] : data,
  });
}

function handleMockStripeRequest(args: {
  readonly input: string;
  readonly init: RequestInit;
  readonly lists: Map<string, readonly unknown[]>;
  readonly state: State;
  readonly writes: { path: string; data: URLSearchParams }[];
}): Response {
  const { pathname: path } = new URL(args.input);
  if (args.init.method === 'GET') {
    return handleMockStripeGet(path, args.lists, args.state);
  }
  if (args.init.method !== 'POST' || typeof args.init.body !== 'string')
    throw new Error('Unexpected Stripe write');
  args.writes.push({ path, data: new URLSearchParams(args.init.body) });
  return Response.json({
    id:
      path === '/v1/products'
        ? product.id
        : 'created_' + (path.split('/').at(-1) ?? ''),
    ...(path === '/v1/webhook_endpoints'
      ? { secret: 'whsec_newly_created' }
      : {}),
  });
}

function provider(state: State = {}) {
  const writes: { path: string; data: URLSearchParams }[] = [];
  const live = {
    ...portal,
    features: {
      ...portal.features,
      subscription_update: {
        ...portal.features.subscription_update,
        products: state.products ?? products,
      },
    },
  };
  const lists = new Map<string, readonly unknown[]>([
    ['/v1/products', [product]],
    ['/v1/prices', [price, ...(state.extraPrices ?? [])]],
    ['/v1/billing_portal/configurations', [live]],
    ['/v1/webhook_endpoints', [state.webhook ?? webhook]],
  ]);
  const transport = (input: string, init: RequestInit): Promise<Response> =>
    Promise.resolve(
      handleMockStripeRequest({ input, init, lists, state, writes })
    );
  const stripe = new Stripe('fixture', {
    host: 'stripe.test',
    maxNetworkRetries: 0,
    httpClient: Stripe.createFetchHttpClient(transport),
  });
  return {
    writes,
    reconcile: (switchablePriceKeys = offer.switchablePriceKeys) =>
      reconcileStripeOffer(
        stripe,
        { ...offer, switchablePriceKeys },
        ctx,
        createNoopLogger()
      ),
  };
}

test('Stripe creates the monthly offer with localized amounts, a restricted portal and payment notifications', async () => {
  const client = provider({ fresh: true });
  const result = await client.reconcile();
  expect(result.prices).toEqual([
    { key: 'monthly', priceId: 'created_prices' },
  ]);
  expect(client.writes.map((entry) => entry.path)).toEqual([
    '/v1/products',
    '/v1/prices',
    '/v1/billing_portal/configurations',
    '/v1/webhook_endpoints',
  ]);
  const [, created, config, endpoint] = client.writes;
  expect(created?.data.get('currency_options[inr][unit_amount]')).toBe('29900');
  expect(created?.data.get('recurring[trial_period_days]')).toBe('7');
  expect(created?.data.get('metadata[catalog_price_id]')).toBe('monthly');
  expect(created?.data.get('metadata[price_version]')).toBe('1');
  expect(
    config?.data.get('features[subscription_update][products][0][product]')
  ).toBe(product.id);
  expect(endpoint?.data.get('url')).toBe(ctx.callbackUrl);
  expect([...(endpoint?.data.values() ?? [])]).toContain('charge.refunded');
  expect([...(endpoint?.data.values() ?? [])]).toContain(
    'charge.dispute.created'
  );
  expect([...(endpoint?.data.values() ?? [])]).toContain(
    'charge.dispute.closed'
  );
  expect([...(endpoint?.data.values() ?? [])]).toContain(
    'invoice.payment_failed'
  );
  expect(result.newWebhookSecret).toBe('whsec_newly_created');
});

test('replaying a matching catalog does not update prices, portal or webhook', async () => {
  const client = provider();
  const original = await client.reconcile();
  expect(await client.reconcile()).toEqual(original);
  expect(original.prices).toEqual([{ key: 'monthly', priceId: price.id }]);
  expect(client.writes).toEqual([]);
});

for (const [reason, detail] of Object.entries({
  amount: { ...price, unit_amount: 701 },
  currency: { ...price, currency: 'eur' },
  localized: { ...price, currency_options: { inr: { unit_amount: 29899 } } },
  duration: { ...price, recurring: { ...price.recurring, interval_count: 2 } },
  archived: { ...price, active: false },
})) {
  test('Stripe replaces a price with drift in ' + reason, async () => {
    const client = provider({ detail });
    await client.reconcile();
    expect(client.writes.map((entry) => entry.path)).toEqual([
      '/v1/prices/price_paid',
      '/v1/prices',
      '/v1/billing_portal/configurations/portal_plus',
    ]);
    expect(client.writes[0]?.data.get('active')).toBe('false');
    expect(client.writes[1]?.data.get('transfer_lookup_key')).toBe('true');
    expect(client.writes[1]?.data.get('currency')).toBe('usd');
  });
}

test('a retrieved price must be the requested lookup and product before any archive or transfer', async () => {
  for (const mismatch of [
    { id: 'price_other' },
    { lookup_key: 'yearly' },
    { product: 'prod_other' },
  ]) {
    const client = provider({ detail: { ...price, ...mismatch } });
    await expect(client.reconcile()).rejects.toThrow('price identity');
    expect(client.writes).toEqual([]);
  }
});

test('portal comparison detects substituted and extra products even with matching first price ids', async () => {
  for (const entries of [
    [{ product: 'prod_wrong', prices: [price.id] }],
    [...products, { product: 'prod_extra', prices: ['price_other'] }],
  ]) {
    const client = provider({ products: entries });
    await client.reconcile();
    expect(client.writes.map((entry) => entry.path)).toEqual([
      '/v1/billing_portal/configurations/portal_plus',
    ]);
    expect(
      client.writes[0]?.data.get(
        'features[subscription_update][products][0][product]'
      )
    ).toBe(product.id);
  }
});

test('only the orphan for the requested lookup is archived and a disabled subscription endpoint is repaired', async () => {
  const extraPrices = [
    { id: 'price_orphan', product: 'prod_old', lookup_key: 'monthly' },
    {
      id: 'price_unrelated',
      product: 'prod_old',
      lookup_key: 'something_else',
    },
  ];
  const client = provider({
    extraPrices,
    webhook: { ...webhook, status: 'disabled' },
  });
  await client.reconcile();
  expect(client.writes.map((entry) => entry.path)).toEqual([
    '/v1/prices/price_orphan',
    '/v1/webhook_endpoints/we_plus',
  ]);
  expect(client.writes[1]?.data.get('disabled')).toBe('false');
});

test('Stripe subscription transitions distinguish failed renewal from terminal states', () => {
  for (const [state, status] of Object.entries({
    active: 'active',
    incomplete: 'incomplete',
    trialing: 'trialing',
    past_due: 'delinquent',
    canceled: 'ended',
    paused: 'ended',
    unpaid: 'ended',
    incomplete_expired: 'ended',
    unknown: 'ended',
  } as const)) {
    expect(membershipStatusOf(state)).toBe(status);
  }
});

test('the portal retains no previous product when an offer stops allowing price switches', async () => {
  const client = provider();
  await client.reconcile([]);
  expect(client.writes.map((entry) => entry.path)).toEqual([
    '/v1/billing_portal/configurations/portal_plus',
  ]);
  const empty = provider({ products: [] });
  await empty.reconcile([]);
  expect(empty.writes).toEqual([]);
});

test('Stripe stamps price_version and tax_behavior when configured and returns null webhook secret on existing endpoint', async () => {
  const client = provider({ fresh: true });
  const versionedSpec = {
    ...spec,
    version: '2',
    taxBehavior: 'exclusive' as const,
  };
  const stripe = new Stripe('fixture', {
    host: 'stripe.test',
    maxNetworkRetries: 0,
    httpClient: Stripe.createFetchHttpClient(
      (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const { pathname: path } = new URL(url);
        if (init?.method === 'GET') {
          return Promise.resolve(
            Response.json({ object: 'list', has_more: false, data: [] })
          );
        }
        client.writes.push({
          path,
          data: new URLSearchParams(
            typeof init?.body === 'string' ? init.body : ''
          ),
        });
        return Promise.resolve(
          Response.json({
            id: path === '/v1/products' ? product.id : 'created_item',
            ...(path === '/v1/webhook_endpoints' ? { secret: 'whsec_v2' } : {}),
          })
        );
      }
    ),
  });
  const result = await reconcileStripeOffer(
    stripe,
    { ...offer, prices: { monthly: versionedSpec } },
    ctx,
    createNoopLogger()
  );
  const priceWrite = client.writes.find((w) => w.path === '/v1/prices');
  expect(priceWrite?.data.get('metadata[catalog_price_id]')).toBe('monthly');
  expect(priceWrite?.data.get('metadata[price_version]')).toBe('2');
  expect(priceWrite?.data.get('tax_behavior')).toBe('exclusive');
  expect(result.newWebhookSecret).toBe('whsec_v2');

  const existing = provider();
  const existingResult = await existing.reconcile();
  expect(existingResult.newWebhookSecret).toBeNull();
});
