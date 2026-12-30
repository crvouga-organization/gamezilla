import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import { StripeTestMode } from '@platform/payments-stripe-harness/stripe-test-mode';
import { reconcileStripeOffer } from '@platform/payments-stripe-shared/offer-reconcile';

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

const ctx = { callbackUrl: 'https://api.test/api/billing/callback/stripe' };
const log = createNoopLogger();

async function catalogOf(stripe: StripeTestMode) {
  const [products, prices, portals, webhooks] = await Promise.all([
    stripe.stripe.products.list({ limit: 100 }),
    stripe.stripe.prices.list({
      limit: 100,
      expand: ['data.currency_options'],
    }),
    stripe.stripe.billingPortal.configurations.list({ limit: 100 }),
    stripe.stripe.webhookEndpoints.list({ limit: 100 }),
  ]);
  return {
    products: products.data,
    prices: prices.data,
    portals: portals.data,
    webhooks: webhooks.data,
  };
}

type ReconcileResult = Awaited<ReturnType<typeof reconcileStripeOffer>>;

async function expectOfferCatalog(
  stripe: StripeTestMode,
  result: ReconcileResult
): Promise<void> {
  expect(result.products).toHaveLength(1);
  expect(result.prices).toHaveLength(2);

  const catalog = await catalogOf(stripe);
  const [webhook] = catalog.webhooks;
  expect(webhook?.id).toBe(result.webhookEndpointId);
  expect(webhook?.url).toBe(ctx.callbackUrl);

  const portal = catalog.portals.find(
    (c) => c.id === result.portalConfigurationId
  );
  expect(portal?.features.subscription_cancel).toMatchObject({
    enabled: true,
    mode: 'at_period_end',
  });
  const priceIds = result.prices.map((p) => p.priceId);
  expect(portal?.features.subscription_update).toMatchObject({
    enabled: true,
    proration_behavior: 'create_prorations',
    trial_update_behavior: 'continue_trial',
    products: [{ product: result.products[0]?.productId, prices: priceIds }],
  });
  expect(portal?.default_return_url).toBe('https://api.test/more/billing');

  const monthly = catalog.prices.find(
    (p) => p.lookup_key === 'subscription_monthly'
  );
  expect(monthly?.recurring).toMatchObject({
    interval: 'month',
    trial_period_days: 7,
  });
  expect(monthly?.currency_options?.['inr']?.unit_amount).toBe(29_900);
}

describe('reconcileStripeOffer', () => {
  test('creates the product, both prices, the portal and the webhook', async () => {
    const stripe = new StripeTestMode({ nowMs: 1_800_000_000_000 });
    const result = await reconcileStripeOffer(stripe.stripe, offer, ctx, log);
    await expectOfferCatalog(stripe, result);
  });

  test('a second run is a no-op', async () => {
    const stripe = new StripeTestMode({ nowMs: 1_800_000_000_000 });
    const first = await reconcileStripeOffer(stripe.stripe, offer, ctx, log);
    const before = await catalogOf(stripe);
    const second = await reconcileStripeOffer(stripe.stripe, offer, ctx, log);
    const after = await catalogOf(stripe);
    expect(after.products.map((p) => p.id)).toEqual(
      before.products.map((p) => p.id)
    );
    expect(after.prices.map((p) => [p.id, p.active])).toEqual(
      before.prices.map((p) => [p.id, p.active])
    );
    expect(after.portals.map((p) => p.id)).toEqual(
      before.portals.map((p) => p.id)
    );
    expect(after.webhooks.map((w) => w.id)).toEqual(
      before.webhooks.map((w) => w.id)
    );
    expect(first.newWebhookSecret).toMatch(/^whsec_/);
    expect(second).toEqual({ ...first, newWebhookSecret: null });
  });
});

describe('reconcileStripeOffer portal drift', () => {
  test('a stray monthly price added to the portal in the dashboard is dropped from the portal, not offered twice, and stays active', async () => {
    const stripe = new StripeTestMode({ nowMs: 1_800_000_000_000 });
    const first = await reconcileStripeOffer(stripe.stripe, offer, ctx, log);
    const productId = present(first.products[0]?.productId, 'first product');
    const stray = await stripe.stripe.prices.create({
      product: productId,
      currency: 'usd',
      unit_amount: 700,
      recurring: { interval: 'month', trial_period_days: 7 },
    });
    await stripe.stripe.billingPortal.configurations.update(
      first.portalConfigurationId,
      {
        features: {
          customer_update: { enabled: false, allowed_updates: [] },
          invoice_history: { enabled: true },
          payment_method_update: { enabled: true },
          subscription_cancel: {
            enabled: true,
            mode: 'at_period_end',
            proration_behavior: 'none',
            cancellation_reason: {
              enabled: true,
              options: ['too_expensive', 'missing_features', 'other'],
            },
          },
          subscription_update: {
            enabled: true,
            default_allowed_updates: ['price'],
            proration_behavior: 'create_prorations',
            products: [
              {
                product: productId,
                prices: [...first.prices.map((p) => p.priceId), stray.id],
              },
            ],
          },
        },
      }
    );
    const second = await reconcileStripeOffer(stripe.stripe, offer, ctx, log);
    const { prices, portals } = await catalogOf(stripe);
    const portal = portals.find((c) => c.id === second.portalConfigurationId);
    const offered = portal?.features.subscription_update?.products;
    expect(offered).toHaveLength(1);
    expect(offered?.[0]).toMatchObject({
      product: productId,
      prices: second.prices.map((p) => p.priceId),
    });
    expect(second.prices.map((p) => p.priceId)).toEqual(
      first.prices.map((p) => p.priceId)
    );
    expect(prices.find((p) => p.id === stray.id)?.active).toBe(true);
  });
});

describe('reconcileStripeOffer dashboard drift', () => {
  test('a product whose wording drifted in the dashboard is restored to the offer wording without churning prices', async () => {
    const stripe = new StripeTestMode({ nowMs: 1_800_000_000_000 });
    const first = await reconcileStripeOffer(stripe.stripe, offer, ctx, log);
    const productId = present(first.products[0]?.productId, 'first product');
    await stripe.stripe.products.update(productId, {
      name: 'Unlimited',
      description: 'Support Acme. Play is free without ads.',
    });
    const second = await reconcileStripeOffer(stripe.stripe, offer, ctx, log);
    const { products, prices } = await catalogOf(stripe);
    expect(products[0]?.name).toBe(offer.product.name);
    expect(products[0]?.description).toBe(offer.product.description);
    expect(second.prices.map((p) => p.priceId)).toEqual(
      first.prices.map((p) => p.priceId)
    );
    expect(prices.filter((p) => p.active)).toHaveLength(2);
  });

  test('a moved callback path moves our endpoint, keeping its secret', async () => {
    const stripe = new StripeTestMode({ nowMs: 1_800_000_000_000 });
    const old = { callbackUrl: 'https://api.test/api/billing/callback' };
    const first = await reconcileStripeOffer(stripe.stripe, offer, old, log);
    const secret = stripe.runtime.instance().apiWebhookEndpoints()[0]?.secret;
    const moved = await reconcileStripeOffer(stripe.stripe, offer, ctx, log);
    const { webhooks } = await catalogOf(stripe);
    expect(webhooks.map((w) => [w.id, w.url])).toEqual([
      [first.webhookEndpointId, ctx.callbackUrl],
    ]);
    expect(moved.webhookEndpointId).toBe(first.webhookEndpointId);
    expect(stripe.runtime.instance().apiWebhookEndpoints()[0]?.secret).toBe(
      secret
    );
  });
});
