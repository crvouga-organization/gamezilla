import type { OfferPriceSpec } from '@pkgs/billing-root-shared-ts/offer';
import type Stripe from 'stripe';

export const STRIPE_CATALOG_PRICE_METADATA_KEY = 'catalog_price_id' as const;
export const STRIPE_PRICE_VERSION_METADATA_KEY = 'price_version' as const;

export function toLivePriceSnapshot(price: Stripe.Price): LivePriceSnapshot {
  const snakeCo = normalizeSnakeCurrencyOptions(price.currency_options);
  const currencyOptions: Record<string, { unitAmount?: number | null }> = {};
  for (const [k, v] of Object.entries(snakeCo)) {
    currencyOptions[k] = { unitAmount: v };
  }
  return {
    unitAmount: price.unit_amount,
    currency: price.currency,
    interval:
      (price.recurring?.interval_count ?? 1) === 1
        ? (price.recurring?.interval ?? null)
        : null,
    trialPeriodDays: price.recurring?.trial_period_days ?? null,
    active: price.active,
    taxBehavior: price.tax_behavior ?? null,
    product: price.product,
    currencyOptions,
  };
}

export function buildStripePriceCreateParams(args: {
  readonly productId: string;
  readonly spec: OfferPriceSpec;
  readonly transferLookupKey: boolean;
}): Stripe.PriceCreateParams {
  const { productId, spec, transferLookupKey } = args;
  return {
    product: productId,
    unit_amount: spec.unitAmount,
    currency: spec.currency,
    recurring: {
      interval: spec.interval,
      ...(spec.trialPeriodDays === undefined
        ? {}
        : { trial_period_days: spec.trialPeriodDays }),
    },
    lookup_key: spec.catalogPriceId,
    transfer_lookup_key: transferLookupKey,
    currency_options: currencyOptionsToSnake(spec.currencyOptions),
    metadata: {
      [STRIPE_CATALOG_PRICE_METADATA_KEY]: spec.catalogPriceId,
      [STRIPE_PRICE_VERSION_METADATA_KEY]: spec.version ?? '1',
    },
    ...(spec.taxBehavior === undefined
      ? {}
      : { tax_behavior: spec.taxBehavior }),
  };
}

export function normalizeCurrencyOptions(
  raw: Record<string, { unitAmount?: number | null }> | null | undefined
): Record<string, number> {
  if (raw === null || raw === undefined) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v?.unitAmount === 'number') {
      out[k.toLowerCase()] = v.unitAmount;
    }
  }
  return out;
}

export function normalizeSnakeCurrencyOptions(
  raw: Record<string, { unit_amount?: number | null }> | null | undefined
): Record<string, number> {
  if (raw === null || raw === undefined) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v?.unit_amount === 'number') {
      out[k.toLowerCase()] = v.unit_amount;
    }
  }
  return out;
}

function currencyOptionsToSnake(
  spec: Readonly<Record<string, { readonly unitAmount: number }>>
): Record<string, { unit_amount: number }> {
  const out: Record<string, { unit_amount: number }> = {};
  for (const [k, v] of Object.entries(spec)) {
    out[k.toLowerCase()] = { unit_amount: v.unitAmount };
  }
  return out;
}

function specCurrencyAmountMap(spec: OfferPriceSpec): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(spec.currencyOptions)) {
    out[k.toLowerCase()] = v.unitAmount;
  }
  return out;
}

function specCurrencyOptionsMatchLive(
  spec: Record<string, number>,
  live: Record<string, number>
): boolean {
  for (const [k, v] of Object.entries(spec)) {
    if (live[k] !== v) return false;
  }
  return true;
}
export function priceProductId(product: unknown): string | null {
  if (typeof product === 'string') return product;
  if (
    product !== null &&
    typeof product === 'object' &&
    'id' in product &&
    typeof product.id === 'string'
  ) {
    return product.id;
  }
  return null;
}

export type LivePriceSnapshot = {
  readonly unitAmount: number | null;
  readonly currency: string;
  readonly interval: string | null;
  readonly trialPeriodDays: number | null;
  readonly active: boolean;
  readonly taxBehavior?: string | null;
  readonly product?: string | { id: string } | null;
  readonly currencyOptions?: Record<
    string,
    { unitAmount?: number | null }
  > | null;
};

function priceScalarsMatchSpec(
  live: LivePriceSnapshot,
  spec: OfferPriceSpec
): boolean {
  return (
    live.unitAmount === spec.unitAmount &&
    live.currency?.toLowerCase() === spec.currency.toLowerCase() &&
    live.interval === spec.interval &&
    (live.trialPeriodDays ?? null) === (spec.trialPeriodDays ?? null) &&
    (spec.taxBehavior === undefined || live.taxBehavior === spec.taxBehavior)
  );
}

export function priceMatchesSpec(
  live: LivePriceSnapshot,
  spec: OfferPriceSpec,
  expectedProductId: string
): boolean {
  if (!live.active) return false;
  if (priceProductId(live.product ?? null) !== expectedProductId) return false;
  if (!priceScalarsMatchSpec(live, spec)) return false;
  const liveCo = normalizeCurrencyOptions(live.currencyOptions ?? undefined);
  return specCurrencyOptionsMatchLive(specCurrencyAmountMap(spec), liveCo);
}

export type PriceReconcileAction = 'noop' | 'replace';

export function decidePriceReconcile(
  live: { id: string } | null | undefined,
  liveDetail: LivePriceSnapshot | null | undefined,
  spec: OfferPriceSpec,
  expectedProductId: string
): PriceReconcileAction {
  if (live === undefined || live === null || !liveDetail) return 'replace';
  if (priceMatchesSpec(liveDetail, spec, expectedProductId)) return 'noop';
  return 'replace';
}
