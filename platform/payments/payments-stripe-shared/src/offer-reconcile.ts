import type { Logger } from '@platform/logger-shared/logger';
import type {
  CancellationReason,
  OfferPriceSpec,
  SubscriptionOffer,
} from '@platform/payments-shared/offer';
import type Stripe from 'stripe';

import { STRIPE_SUBSCRIPTION_CALLBACK_EVENT_TYPES } from './callback-events';

type StripeCancellationReason =
  Stripe.BillingPortal.ConfigurationCreateParams.Features.SubscriptionCancel.CancellationReason.Option;

const STRIPE_CANCELLATION_REASON: Readonly<
  Record<CancellationReason, StripeCancellationReason>
> = {
  too_expensive: 'too_expensive',
  missing_features: 'missing_features',
  switched_service: 'switched_service',
  unused: 'unused',
  customer_service: 'customer_service',
  too_complex: 'too_complex',
  low_quality: 'low_quality',
  other: 'other',
};

import {
  buildStripePriceCreateParams,
  decidePriceReconcile,
  priceMatchesSpec,
  priceProductId,
  STRIPE_CATALOG_PRICE_METADATA_KEY,
  STRIPE_PRICE_VERSION_METADATA_KEY,
  toLivePriceSnapshot,
} from './offer-price-compare';

export { STRIPE_CATALOG_PRICE_METADATA_KEY, STRIPE_PRICE_VERSION_METADATA_KEY };

const STRIPE_CATALOG_PRODUCT_METADATA_KEY = 'catalog_product_id' as const;
export const STRIPE_PORTAL_CONFIGURATION_METADATA_KEY =
  'catalog_portal_configuration_id' as const;
export const STRIPE_PORTAL_CONFIGURATION_ID = 'default' as const;

const TAG = 'stripe reconcile offer';

export type OfferReconcileContext = {
  readonly callbackUrl: string;
  readonly skipWebhookEndpoint?: boolean;
};

export type OfferReconcileResult = {
  readonly products: ReadonlyArray<{
    readonly key: string;
    readonly productId: string;
  }>;
  readonly prices: ReadonlyArray<{
    readonly key: string;
    readonly priceId: string;
  }>;
  readonly portalConfigurationId: string;
  readonly webhookEndpointId: string;
  readonly newWebhookSecret: string | null;
};

async function findProductByCatalogId(
  stripe: Stripe,
  catalogProductId: string
): Promise<Stripe.Product | null> {
  const matches: Stripe.Product[] = [];
  for await (const p of stripe.products.list({ active: true, limit: 100 })) {
    if (
      p.metadata?.[STRIPE_CATALOG_PRODUCT_METADATA_KEY] === catalogProductId
    ) {
      matches.push(p);
    }
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => a.created - b.created);
  const chosen = matches[0];
  if (chosen === undefined) return null;
  if (matches.length > 1) {
    console.warn(
      `[${TAG}] ${matches.length} active products share ${STRIPE_CATALOG_PRODUCT_METADATA_KEY}=${catalogProductId} — using ${chosen.id} (oldest). Archive extras in Stripe Dashboard if needed.`
    );
  }
  return chosen;
}

async function ensureProduct(
  stripe: Stripe,
  offer: SubscriptionOffer,
  log: Logger
): Promise<Stripe.Product> {
  const def = offer.product;
  const existing = await findProductByCatalogId(stripe, def.catalogProductId);
  if (existing !== null) {
    if (
      existing.name !== def.name ||
      existing.description !== def.description
    ) {
      await stripe.products.update(existing.id, {
        name: def.name,
        description: def.description,
      });
      log.info(
        `[${TAG}] updated product ${existing.id} (${STRIPE_CATALOG_PRODUCT_METADATA_KEY}=${def.catalogProductId})`
      );
    }
    return existing;
  }
  const created = await stripe.products.create({
    name: def.name,
    description: def.description,
    metadata: {
      [STRIPE_CATALOG_PRODUCT_METADATA_KEY]: def.catalogProductId,
    },
  });
  log.info(
    `[${TAG}] created product ${created.id} (${STRIPE_CATALOG_PRODUCT_METADATA_KEY}=${def.catalogProductId})`
  );
  return created;
}

async function listPricesForLookup(
  stripe: Stripe,
  catalogPriceId: string
): Promise<Stripe.Price[]> {
  const listed = await stripe.prices.list({
    lookup_keys: [catalogPriceId],
    active: true,
    limit: 20,
  });
  return listed.data.filter((p) => p.lookup_key === catalogPriceId);
}

async function archiveNonKeeperPricesForLookup(args: {
  readonly stripe: Stripe;
  readonly catalogPriceId: string;
  readonly canonicalProductId: string;
  readonly keeperId: string | null;
  readonly listed: readonly Stripe.Price[];
  readonly log: Logger;
}): Promise<void> {
  for (const p of args.listed) {
    const pid = priceProductId(p.product);
    if (pid === null || p.id === args.keeperId) continue;
    await args.stripe.prices.update(p.id, { active: false });
    args.log.info(
      pid === args.canonicalProductId
        ? `[${TAG}] archived duplicate price ${p.id} (${args.catalogPriceId} on canonical product ${pid}, keeper is ${args.keeperId ?? 'none'})`
        : `[${TAG}] archived orphan price ${p.id} (${args.catalogPriceId} on ${pid}, canonical product is ${args.canonicalProductId})`
    );
  }
}

async function resolveLivePrice(args: {
  readonly stripe: Stripe;
  readonly spec: OfferPriceSpec;
  readonly productId: string;
  readonly log: Logger;
}): Promise<{
  readonly live: Stripe.Price | null;
  readonly liveDetail: Stripe.Price | null;
}> {
  const { stripe, spec, productId, log } = args;
  const listed = await listPricesForLookup(stripe, spec.catalogPriceId);
  const live =
    listed.find((p) => priceProductId(p.product) === productId) ?? null;
  let liveDetail: Stripe.Price | null = null;
  if (live !== null) {
    liveDetail = await stripe.prices.retrieve(live.id, {
      expand: ['currency_options'],
    });
    if (
      liveDetail.id !== live.id ||
      liveDetail.lookup_key !== spec.catalogPriceId ||
      priceProductId(liveDetail.product) !== productId
    )
      throw new Error(
        'stripe: price identity changed during offer reconciliation'
      );
  }
  await archiveNonKeeperPricesForLookup({
    stripe,
    catalogPriceId: spec.catalogPriceId,
    canonicalProductId: productId,
    keeperId: live?.id ?? null,
    listed,
    log,
  });
  return { live, liveDetail };
}

async function reconcileOnePrice(args: {
  readonly stripe: Stripe;
  readonly priceKey: string;
  readonly spec: OfferPriceSpec;
  readonly productId: string;
  readonly log: Logger;
}): Promise<string> {
  const { stripe, priceKey, spec, productId, log } = args;

  const { live, liveDetail } = await resolveLivePrice({
    stripe,
    spec,
    productId,
    log,
  });

  const liveSnap = liveDetail === null ? null : toLivePriceSnapshot(liveDetail);
  const action = decidePriceReconcile(
    live ?? undefined,
    liveSnap ?? undefined,
    spec,
    productId
  );

  if (action === 'noop' && live !== null) {
    log.info(`[${TAG}] price ${priceKey} (${spec.catalogPriceId}) unchanged`);
    return live.id;
  }

  if (
    live !== null &&
    liveSnap !== null &&
    !priceMatchesSpec(liveSnap, spec, productId)
  ) {
    await stripe.prices.update(live.id, { active: false });
    log.info(`[${TAG}] archived price ${live.id} (${spec.catalogPriceId})`);
  }

  const created = await stripe.prices.create(
    buildStripePriceCreateParams({
      productId,
      spec,
      transferLookupKey: live !== null,
    })
  );
  log.info(`[${TAG}] created price ${created.id} (${spec.catalogPriceId})`);
  return created.id;
}

type PortalFeaturesParam =
  Stripe.BillingPortal.ConfigurationCreateParams['features'];

const TRIAL_UPDATE_BEHAVIOR = 'continue_trial';

type WithTrialUpdateBehavior = {
  readonly trial_update_behavior?: string;
};

type SubscriptionUpdateParam = NonNullable<
  PortalFeaturesParam['subscription_update']
> &
  WithTrialUpdateBehavior;

function portalFeaturesParam(
  offer: SubscriptionOffer,
  productId: string,
  priceIdsByKey: Readonly<Record<string, string>>
): PortalFeaturesParam {
  const allowedPrices = offer.switchablePriceKeys
    .map((key) => priceIdsByKey[key])
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  const subscriptionUpdate: SubscriptionUpdateParam = {
    enabled: true,
    default_allowed_updates: ['price'],
    proration_behavior: 'create_prorations',
    trial_update_behavior: TRIAL_UPDATE_BEHAVIOR,
    ...(allowedPrices.length === 0
      ? {}
      : { products: [{ product: productId, prices: allowedPrices }] }),
  };
  return {
    customer_update: { enabled: false, allowed_updates: [] },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: {
      enabled: true,
      mode: 'at_period_end',
      proration_behavior: 'none',
      cancellation_reason: {
        enabled: offer.portal.cancellationReasons.length > 0,
        options: offer.portal.cancellationReasons.map(
          (reason) => STRIPE_CANCELLATION_REASON[reason]
        ),
      },
    },
    subscription_update: subscriptionUpdate,
  };
}

function sameStringSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sorted = [...a].sort();
  const wanted = [...b].sort();
  return sorted.every((value, index) => value === wanted[index]);
}

function stringList(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function portalProductsMatch(
  live: LivePortalFeatures['subscription_update']['products'],
  wanted: SubscriptionUpdateParam['products']
): boolean {
  if (!Array.isArray(wanted)) return !live?.length;
  if (!Array.isArray(live) || live.length !== 1 || wanted.length !== 1)
    return false;
  const [actual] = live;
  const [expected] = wanted;
  return (
    actual?.product === expected?.product &&
    sameStringSet(stringList(actual?.prices), stringList(expected?.prices))
  );
}

function trialUpdateBehaviorOf(subscriptionUpdate: object): unknown {
  return 'trial_update_behavior' in subscriptionUpdate
    ? subscriptionUpdate.trial_update_behavior
    : undefined;
}

type LivePortalFeatures = Stripe.BillingPortal.Configuration['features'];

function portalTogglesMatch(
  live: LivePortalFeatures,
  wanted: PortalFeaturesParam
): boolean {
  return (
    live.customer_update.enabled === wanted.customer_update?.enabled &&
    live.invoice_history.enabled === wanted.invoice_history?.enabled &&
    live.payment_method_update.enabled === wanted.payment_method_update?.enabled
  );
}

function subscriptionCancelMatches(
  live: LivePortalFeatures,
  wanted: PortalFeaturesParam
): boolean {
  const liveCancel = live.subscription_cancel;
  const wantedCancel = wanted.subscription_cancel;
  return (
    liveCancel.enabled === wantedCancel?.enabled &&
    liveCancel.mode === wantedCancel?.mode &&
    liveCancel.proration_behavior === wantedCancel?.proration_behavior &&
    sameStringSet(
      stringList(liveCancel.cancellation_reason?.options),
      stringList(wantedCancel?.cancellation_reason?.options)
    )
  );
}

function subscriptionUpdateMatches(
  live: LivePortalFeatures,
  wanted: PortalFeaturesParam
): boolean {
  const liveUpdate = live.subscription_update;
  const wantedUpdate = wanted.subscription_update;
  return (
    liveUpdate.enabled === wantedUpdate?.enabled &&
    liveUpdate.proration_behavior === wantedUpdate?.proration_behavior &&
    trialUpdateBehaviorOf(liveUpdate) === TRIAL_UPDATE_BEHAVIOR &&
    sameStringSet(
      stringList(liveUpdate.default_allowed_updates),
      stringList(wantedUpdate?.default_allowed_updates)
    ) &&
    portalProductsMatch(liveUpdate.products, wantedUpdate?.products)
  );
}

function featuresMatchLive(
  live: LivePortalFeatures,
  wanted: PortalFeaturesParam
): boolean {
  return (
    portalTogglesMatch(live, wanted) &&
    subscriptionCancelMatches(live, wanted) &&
    subscriptionUpdateMatches(live, wanted)
  );
}

async function reconcilePortalConfiguration(args: {
  readonly stripe: Stripe;
  readonly offer: SubscriptionOffer;
  readonly ctx: OfferReconcileContext;
  readonly productId: string;
  readonly priceIdsByKey: Readonly<Record<string, string>>;
  readonly log: Logger;
}): Promise<string> {
  const wanted = portalFeaturesParam(
    args.offer,
    args.productId,
    args.priceIdsByKey
  );
  const params: Stripe.BillingPortal.ConfigurationCreateParams = {
    business_profile: {
      headline: args.offer.portal.businessProfileHeadline,
    },
    default_return_url: `${new URL(args.ctx.callbackUrl).origin}${args.offer.portal.defaultReturnUrlPath}`,
    features: wanted,
    metadata: {
      [STRIPE_PORTAL_CONFIGURATION_METADATA_KEY]:
        STRIPE_PORTAL_CONFIGURATION_ID,
    },
  };
  const listed = await args.stripe.billingPortal.configurations.list({
    active: true,
    limit: 100,
  });
  const live =
    listed.data.find(
      (configuration) =>
        configuration.metadata?.[STRIPE_PORTAL_CONFIGURATION_METADATA_KEY] ===
        STRIPE_PORTAL_CONFIGURATION_ID
    ) ?? null;
  if (live === null) {
    const created =
      await args.stripe.billingPortal.configurations.create(params);
    args.log.info(`[${TAG}] created portal configuration ${created.id}`);
    return created.id;
  }
  if (
    featuresMatchLive(live.features, wanted) &&
    live.business_profile.headline ===
      args.offer.portal.businessProfileHeadline &&
    live.default_return_url === params.default_return_url
  ) {
    args.log.info(`[${TAG}] portal configuration ${live.id} unchanged`);
    return live.id;
  }
  await args.stripe.billingPortal.configurations.update(live.id, params);
  args.log.info(`[${TAG}] updated portal configuration ${live.id}`);
  return live.id;
}

async function reconcileWebhookEndpoint(args: {
  readonly ctx: OfferReconcileContext;
  readonly description: string;
  readonly stripe: Stripe;
  readonly log: Logger;
}): Promise<{ readonly id: string; readonly secret: string | null }> {
  const wantedEvents = [...STRIPE_SUBSCRIPTION_CALLBACK_EVENT_TYPES];
  const listed = await args.stripe.webhookEndpoints.list({ limit: 100 });
  const live =
    listed.data.find((e) => e.url === args.ctx.callbackUrl) ??
    listed.data.find((e) => e.description === args.description) ??
    null;
  if (live === null) {
    const created = await args.stripe.webhookEndpoints.create({
      url: args.ctx.callbackUrl,
      enabled_events: wantedEvents,
      description: args.description,
    });
    args.log.info(`[${TAG}] created webhook endpoint ${created.id}`);
    return { id: created.id, secret: created.secret ?? null };
  }
  const drift =
    live.url !== args.ctx.callbackUrl ||
    !sameStringSet(live.enabled_events, wantedEvents) ||
    live.description !== args.description ||
    live.status !== 'enabled';
  if (!drift) {
    args.log.info(`[${TAG}] webhook endpoint ${live.id} unchanged`);
    return { id: live.id, secret: null };
  }
  await args.stripe.webhookEndpoints.update(live.id, {
    url: args.ctx.callbackUrl,
    enabled_events: wantedEvents,
    description: args.description,
    disabled: false,
  });
  args.log.info(`[${TAG}] updated webhook endpoint ${live.id}`);
  return { id: live.id, secret: null };
}

export async function reconcileStripeOffer(
  stripe: Stripe,
  offer: SubscriptionOffer,
  ctx: OfferReconcileContext,
  log: Logger
): Promise<OfferReconcileResult> {
  const product = await ensureProduct(stripe, offer, log);

  const prices: Array<{ key: string; priceId: string }> = [];
  const priceIdsByKey: Record<string, string> = {};
  for (const [priceKey, spec] of Object.entries(offer.prices)) {
    const priceId = await reconcileOnePrice({
      stripe,
      priceKey,
      spec,
      productId: product.id,
      log,
    });
    prices.push({ key: priceKey, priceId });
    priceIdsByKey[priceKey] = priceId;
  }

  const portalConfigurationId = await reconcilePortalConfiguration({
    stripe,
    offer,
    ctx,
    productId: product.id,
    priceIdsByKey,
    log,
  });
  const webhook =
    ctx.skipWebhookEndpoint === true
      ? { id: '', secret: null }
      : await reconcileWebhookEndpoint({
          stripe,
          ctx,
          description: offer.callbackDescription,
          log,
        });
  if (webhook.secret !== null) {
    log.warn(
      `[${TAG}] new webhook endpoint: store its signing secret as STRIPE_WEBHOOK_SECRET`
    );
  }
  return {
    products: [{ key: offer.product.catalogProductId, productId: product.id }],
    prices,
    portalConfigurationId,
    webhookEndpointId: webhook.id,
    newWebhookSecret: webhook.secret,
  };
}
