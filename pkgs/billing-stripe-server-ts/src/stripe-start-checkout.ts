import { stripePaidCheckoutReturnUrl } from '@pkgs/billing-root-shared-ts/checkout-return';
import type {
  OfferPriceSpec,
  SubscriptionOffer,
} from '@pkgs/billing-root-shared-ts/offer';
import { resolveOfferPrice } from '@pkgs/billing-root-shared-ts/regional-pricing';
import type {
  StartCheckoutInput,
  StartCheckoutResult,
  SubscriptionChange,
} from '@pkgs/billing-root-shared-ts/subscription';
import type Stripe from 'stripe';
import {
  liveStripeSubscription,
  reusableStripeCheckout,
  STRIPE_CHECKOUT_SELECTION_KEY,
} from './stripe-checkout-reuse';
import { STRIPE_ACCOUNT_METADATA_KEY } from './stripe-subscription-listing';

async function createStripeCustomer(
  stripe: Stripe,
  input: StartCheckoutInput
): Promise<string> {
  const created = await stripe.customers.create(
    {
      ...(input.email === null ? {} : { email: input.email }),
      metadata: { accountId: input.accountId },
    },
    { idempotencyKey: `membership-customer:${input.accountId}` }
  );
  return created.id;
}

function resolveOfferPriceSpec(
  offer: SubscriptionOffer,
  priceKey: string | undefined
): OfferPriceSpec {
  const resolvedKey = priceKey ?? offer.defaultPriceKey;
  const spec = offer.prices[resolvedKey];
  if (spec === undefined)
    throw new Error(`stripe: no offer price for key ${resolvedKey}`);
  return spec;
}

async function activePriceId(
  stripe: Stripe,
  spec: OfferPriceSpec
): Promise<string> {
  const prices = await stripe.prices.list({
    lookup_keys: [spec.catalogPriceId],
    active: true,
    limit: 1,
  });
  const price = prices.data[0];
  if (price === undefined)
    throw new Error(
      `stripe: no active price for lookup key ${spec.catalogPriceId}`
    );
  return price.id;
}

function promotionParams(
  promotionCode: string | undefined
): Partial<Stripe.Checkout.SessionCreateParams> {
  const trimmed = promotionCode?.trim();
  if (trimmed !== undefined && trimmed.length > 0) {
    return { discounts: [{ promotion_code: trimmed }] };
  }
  return { allow_promotion_codes: true };
}

function taxParams(
  spec: OfferPriceSpec
): Partial<Stripe.Checkout.SessionCreateParams> {
  const automaticTax =
    spec.taxBehavior === 'exclusive' || spec.taxBehavior === 'inclusive';
  return {
    customer_update: { address: 'auto' },
    ...(automaticTax ? { automatic_tax: { enabled: true } } : {}),
  };
}

function checkoutSelection(picked: {
  readonly spec: OfferPriceSpec;
  readonly currency: string | undefined;
  readonly trialPeriodDays: number | undefined;
  readonly promotionCode: string | undefined;
}): string {
  return [
    picked.spec.catalogPriceId,
    picked.currency ?? '',
    picked.trialPeriodDays ?? 0,
    picked.promotionCode?.trim() ?? '',
  ].join('|');
}

async function createSubscriptionSession(
  stripe: Stripe,
  args: {
    readonly customer: string;
    readonly accountId: string;
    readonly returnUrl: string;
    readonly priceId: string;
    readonly spec: OfferPriceSpec;
    readonly trialPeriodDays: number | undefined;
    readonly promotionCode: string | undefined;
    readonly currency: string | undefined;
    readonly selection: string;
    readonly generation: string;
  }
): Promise<string> {
  const trialDays = args.trialPeriodDays ?? 0;
  const session = await stripe.checkout.sessions.create(
    {
      mode: 'subscription',
      customer: args.customer,
      client_reference_id: args.accountId,
      metadata: { [STRIPE_CHECKOUT_SELECTION_KEY]: args.selection },
      ...promotionParams(args.promotionCode),
      ...taxParams(args.spec),
      ...(args.currency === undefined ? {} : { currency: args.currency }),
      subscription_data: {
        metadata: { [STRIPE_ACCOUNT_METADATA_KEY]: args.accountId },
        ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
      },
      line_items: [{ price: args.priceId, quantity: 1 }],
      success_url: stripePaidCheckoutReturnUrl(args.returnUrl),
      cancel_url: args.returnUrl,
    },
    {
      idempotencyKey: `membership-checkout:${args.customer}:${args.generation}`,
    }
  );
  return session.url ?? '';
}

type StripeCheckoutStart = {
  readonly stripe: Stripe;
  readonly offer: SubscriptionOffer;
  readonly input: StartCheckoutInput;
  readonly nowMs: number;
  readonly changeOf: (
    subscription: Record<string, unknown>
  ) => Promise<SubscriptionChange | null>;
};

async function liveSubscription(
  args: StripeCheckoutStart,
  customer: string
): Promise<StartCheckoutResult | null> {
  const live = await liveStripeSubscription(args.stripe, customer);
  const change = live === null ? null : await args.changeOf(live);
  return change === null
    ? null
    : { kind: 'live_membership', customerId: customer, change };
}

export async function startStripeCheckout(
  args: StripeCheckoutStart
): Promise<StartCheckoutResult> {
  const { stripe, input, offer } = args;
  const customer =
    input.customerId ?? (await createStripeCustomer(stripe, input));
  const existing = await liveSubscription(args, customer);
  if (existing !== null) return existing;
  const spec = resolveOfferPriceSpec(offer, input.priceKey);
  const currency =
    input.currency === undefined
      ? undefined
      : resolveOfferPrice(spec, input.currency).currency;
  const trialPeriodDays =
    input.trialEligible === false ? undefined : spec.trialPeriodDays;
  const selection = checkoutSelection({
    spec,
    currency,
    trialPeriodDays,
    promotionCode: input.promotionCode,
  });
  const checkout = await reusableStripeCheckout(stripe, {
    customer,
    returnUrl: input.returnUrl,
    selection,
    nowMs: args.nowMs,
  });
  if (checkout.url !== null)
    return { kind: 'checkout', customerId: customer, url: checkout.url };
  const paidMeanwhile = await liveSubscription(args, customer);
  if (paidMeanwhile !== null) return paidMeanwhile;
  const url = await createSubscriptionSession(stripe, {
    customer,
    accountId: input.accountId,
    returnUrl: input.returnUrl,
    priceId: await activePriceId(stripe, spec),
    spec,
    trialPeriodDays,
    promotionCode: input.promotionCode,
    currency,
    selection,
    generation: checkout.generation,
  });
  return { kind: 'checkout', customerId: customer, url };
}
