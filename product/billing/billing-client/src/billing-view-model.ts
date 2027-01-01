import { assert } from '@platform/assert-shared/singleton';
import { numberFormat } from '@platform/intl-format-client/intl-format';
import type {
  OfferPriceSpec,
  SubscriptionOffer,
  TaxBehavior,
} from '@platform/payments-shared/offer';
import { entitlementEndsAtMs } from '@platform/payments-shared/precedence';
import {
  computeSavingsPercent,
  currencyMinorUnitExponent,
  resolveOfferPrice,
} from '@platform/payments-shared/regional-pricing';
import {
  rowConfirmationChangesAtMs,
  rowEntitlementEndsAtMs,
  rowGrantsEntitlement,
  rowSubscriptionConfirmation,
} from '@product/billing-shared/governing-row';
import type { SubscriptionRow } from '@product/billing-shared/subscription-row';

export type SubscriptionEntitlement = 'none' | 'active';

export type SubscriptionState =
  | 'loading'
  | 'none'
  | 'incomplete'
  | 'trialing'
  | 'active'
  | 'canceling'
  | 'delinquent'
  | 'ended';

export type BillingPrimaryAction = 'subscribe' | 'unlock' | 'none';

export type BillingNotice =
  | 'unavailable'
  | 'delinquent'
  | 'incomplete'
  | 'offline'
  | 'confirming'
  | 'unconfirmed'
  | 'unverified';

export type BillingViewInput = {
  readonly canView: boolean;
  readonly canSubscribe: boolean;
  readonly canManage: boolean;
  readonly subscribeUnlockLabel: string | null;
  readonly hasCustomer: boolean;
  readonly row: SubscriptionRow | null;
  readonly trialEligible: boolean;
  readonly nowMs: number;
  readonly graceMs: number;
  readonly confirmedAtMs: number | null;
  readonly online: boolean;
  readonly loading: boolean;
  readonly checkoutReturnedAtMs: number | null;
};

export type BillingView = {
  readonly restoration?: 'restoring' | 'checking' | 'partial';
  readonly entitlement: SubscriptionEntitlement;
  readonly state: SubscriptionState;
  readonly online: boolean;
  readonly periodEndMs: number | null;
  readonly entitlementEndsMs: number | null;
  readonly daysLeft: number | null;
  readonly priceKey: string | null;
  readonly currency: string | null;
  readonly disputed: boolean;
  readonly primary: BillingPrimaryAction;
  readonly unlockLabel: string | null;
  readonly manage: boolean;
  readonly checkAgain: boolean;
  readonly askProvider: boolean;
  readonly notice: BillingNotice | null;
  readonly showPricing: boolean;
  readonly trialOffered: boolean;
  readonly creditCents: number;
};

const DAY_MS = 86_400_000;

export const CHECKOUT_CONFIRMING_MS = 2 * 60_000;

export const HELD_SUBSCRIPTION: ReadonlySet<SubscriptionState> =
  new Set<SubscriptionState>(['trialing', 'active', 'canceling', 'delinquent']);

const NOT_RENEWING: ReadonlySet<SubscriptionState> = new Set<SubscriptionState>(
  ['canceling', 'delinquent', 'ended']
);

const NO_DATE: ReadonlySet<SubscriptionState> = new Set<SubscriptionState>([
  'loading',
  'none',
  'incomplete',
]);
const NO_SUBSCRIPTION: ReadonlySet<SubscriptionState> =
  new Set<SubscriptionState>(['loading', 'none']);

function subscriptionStateOf(row: SubscriptionRow | null): SubscriptionState {
  const canceling =
    row?.cancel_at_period_end === true || row?.cancel_at_period_end === 1;
  switch (row?.status) {
    case 'incomplete':
      return 'incomplete';
    case 'trialing':
      return canceling ? 'canceling' : 'trialing';
    case 'active':
      return canceling ? 'canceling' : 'active';
    case 'delinquent':
      return 'delinquent';
    case 'ended':
      return 'ended';
    default:
      return 'none';
  }
}

function periodEndOf(row: SubscriptionRow | null): number | null {
  if (row === null || row.current_period_end === null) return null;
  const parsed = Date.parse(row.current_period_end);
  return Number.isFinite(parsed) ? parsed : null;
}

function creditCentsOf(row: SubscriptionRow | null): number {
  const raw = row?.credit_cents;
  if (raw === null || raw === undefined || raw === '') return 0;
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.trunc(parsed));
}

type CheckoutReturn = 'confirming' | 'unconfirmed' | null;

const UNCONFIRMED_STATES: ReadonlySet<SubscriptionState> =
  new Set<SubscriptionState>(['none', 'incomplete', 'ended']);

function checkoutReturnOf(
  input: BillingViewInput,
  state: SubscriptionState
): CheckoutReturn {
  const returnedAt = input.checkoutReturnedAtMs;
  if (returnedAt === null || !input.canView || !input.canManage) return null;
  if (!UNCONFIRMED_STATES.has(state)) return null;
  return input.nowMs < returnedAt + CHECKOUT_CONFIRMING_MS
    ? 'confirming'
    : 'unconfirmed';
}

function asksProvider(
  input: BillingViewInput,
  state: SubscriptionState,
  unverified: boolean
): boolean {
  return (
    input.canView &&
    input.canManage &&
    input.online &&
    (UNCONFIRMED_STATES.has(state) || unverified)
  );
}

function providerUnverified(
  input: BillingViewInput,
  row: SubscriptionRow | null
): boolean {
  const confirmation = rowSubscriptionConfirmation(row, input);
  return confirmation === 'stale' || confirmation === 'unverified';
}

function primaryOf(
  input: BillingViewInput,
  state: SubscriptionState,
  entitlement: SubscriptionEntitlement,
  checkout: CheckoutReturn
): BillingPrimaryAction {
  if (!input.canView || state === 'loading') return 'none';
  if (checkout !== null) return 'none';
  const open =
    state === 'ended' ||
    (entitlement === 'none' && (state === 'none' || state === 'incomplete'));
  if (!open) return 'none';
  if (input.canSubscribe) return 'subscribe';
  return input.subscribeUnlockLabel === null ? 'none' : 'unlock';
}

type NoticeFacts = {
  readonly state: SubscriptionState;
  readonly primary: BillingPrimaryAction;
  readonly checkout: CheckoutReturn;
  readonly unverified: boolean;
};

function noticeOf(
  input: BillingViewInput,
  facts: NoticeFacts
): BillingNotice | null {
  const { state, primary, checkout } = facts;
  if (!input.canView) return 'unavailable';
  if (checkout !== null) return checkout;
  if (primary === 'subscribe' && !input.online) return 'offline';
  if (facts.unverified) return 'unverified';
  if (state === 'delinquent') return 'delinquent';
  if (state === 'incomplete' && primary === 'subscribe') return 'incomplete';
  return null;
}

function entitlementEndsOf(
  input: BillingViewInput,
  state: SubscriptionState,
  periodEndMs: number | null
): number | null {
  if (periodEndMs === null || !NOT_RENEWING.has(state)) return null;
  const endsMs = entitlementEndsAtMs(periodEndMs, input.graceMs);
  return endsMs < input.nowMs ? null : endsMs;
}

function confirmingEndsAtMs(input: BillingViewInput): number | null {
  if (input.checkoutReturnedAtMs === null) return null;
  const endsAt = input.checkoutReturnedAtMs + CHECKOUT_CONFIRMING_MS;
  return endsAt > input.nowMs ? endsAt : null;
}

export function billingViewChangesAtMs(input: BillingViewInput): number | null {
  const row = input.canManage ? input.row : null;
  const changes = [
    rowEntitlementEndsAtMs(row, input),
    rowConfirmationChangesAtMs(row, input),
    confirmingEndsAtMs(input),
  ].filter((changeMs): changeMs is number => changeMs !== null);
  return changes.length === 0 ? null : Math.min(...changes);
}

const ISO_CURRENCY = /^[a-z]{3}$/;

function loadingOf(
  input: BillingViewInput,
  row: SubscriptionRow | null
): boolean {
  return input.canManage && input.loading && row === null;
}

function daysLeftOf(periodEndMs: number | null, nowMs: number): number | null {
  if (periodEndMs === null || periodEndMs < nowMs) return null;
  return Math.ceil((periodEndMs - nowMs) / DAY_MS);
}

function priceKeyOf(
  state: SubscriptionState,
  row: SubscriptionRow | null
): string | null {
  return NO_SUBSCRIPTION.has(state) ? null : (row?.price_key ?? null);
}

function currencyOf(row: SubscriptionRow | null): string | null {
  const raw = row?.currency?.trim().toLowerCase();
  return raw !== undefined && ISO_CURRENCY.test(raw) ? raw : null;
}

function disputedOf(
  state: SubscriptionState,
  row: SubscriptionRow | null
): boolean {
  if (NO_SUBSCRIPTION.has(state)) return false;
  const raw = row?.disputed_at;
  return typeof raw === 'string' && raw.trim().length > 0;
}

function manageOf(input: BillingViewInput, loading: boolean): boolean {
  return !loading && input.canView && input.canManage && input.hasCustomer;
}

function offerFor(
  input: BillingViewInput,
  state: SubscriptionState,
  primary: BillingPrimaryAction
): Pick<BillingView, 'showPricing' | 'trialOffered'> {
  return {
    showPricing:
      input.canView && (primary !== 'none' || HELD_SUBSCRIPTION.has(state)),
    trialOffered:
      primary === 'unlock' || (primary === 'subscribe' && input.trialEligible),
  };
}

export function buildBillingView(input: BillingViewInput): BillingView {
  const row = input.canManage ? input.row : null;
  const loading = loadingOf(input, row);
  const state: SubscriptionState = loading
    ? 'loading'
    : subscriptionStateOf(row);
  const entitlement: SubscriptionEntitlement = rowGrantsEntitlement(row, input)
    ? 'active'
    : 'none';
  const periodEndMs = NO_DATE.has(state) ? null : periodEndOf(row);
  const checkout = checkoutReturnOf(input, state);
  const primary = primaryOf(input, state, entitlement, checkout);
  const unverified = !loading && providerUnverified(input, row);
  const askProvider = asksProvider(input, state, unverified);
  return {
    entitlement,
    state,
    online: input.online,
    periodEndMs,
    entitlementEndsMs: entitlementEndsOf(input, state, periodEndMs),
    daysLeft: daysLeftOf(periodEndMs, input.nowMs),
    priceKey: priceKeyOf(state, row),
    currency: currencyOf(row),
    disputed: disputedOf(state, row),
    primary,
    unlockLabel: primary === 'unlock' ? input.subscribeUnlockLabel : null,
    manage: manageOf(input, loading),
    checkAgain: askProvider && (checkout === 'unconfirmed' || unverified),
    askProvider,
    notice: noticeOf(input, { state, primary, checkout, unverified }),
    ...offerFor(input, state, primary),
    creditCents: creditCentsOf(row),
  };
}

export type PriceSummary = {
  readonly key: string;
  readonly interval: OfferPriceSpec['interval'];
  readonly unitAmount: number;
  readonly currency: string;
  readonly perMonthAmount: number;
  readonly savingsPercent: number | null;
  readonly trialDays: number;
  readonly taxBehavior: TaxBehavior;
};

export function summarizeOffer(
  offer: SubscriptionOffer,
  preferredCurrency?: string | null
): readonly PriceSummary[] {
  const resolved = offer.switchablePriceKeys.flatMap((key) => {
    const spec = offer.prices[key];
    return spec === undefined
      ? []
      : [{ spec, price: resolveOfferPrice(spec, preferredCurrency) }];
  });
  const monthly = resolved.find((entry) => entry.price.interval === 'month');
  return resolved.map(({ spec, price }) => {
    const months = price.interval === 'year' ? 12 : 1;
    assert.positiveInteger(months, 'billing interval months must be positive');
    const sameCurrency =
      monthly !== undefined && monthly.price.currency === price.currency;
    const savingsPercent =
      price.interval === 'year' && sameCurrency
        ? computeSavingsPercent(monthly.price.unitAmount, price.unitAmount)
        : null;
    return {
      key: price.key,
      interval: price.interval,
      unitAmount: price.unitAmount,
      currency: price.currency,
      perMonthAmount: Math.floor(price.unitAmount / months),
      savingsPercent,
      trialDays: spec.trialPeriodDays ?? 0,
      taxBehavior: price.taxBehavior,
    };
  });
}

export type OfferedPrice = {
  readonly amount: string;
  readonly interval: OfferPriceSpec['interval'];
  readonly taxBehavior: TaxBehavior;
};

export function offeredPrice(
  prices: readonly PriceSummary[],
  priceKey: string,
  locale: string,
  storePrices: Readonly<Record<string, string>> | undefined
): OfferedPrice | null {
  const price = prices.find((candidate) => candidate.key === priceKey);
  if (price === undefined) return null;
  return {
    amount:
      storePrices?.[price.key] ??
      formatMinorUnits(price.unitAmount, price.currency, locale),
    interval: price.interval,
    taxBehavior: price.taxBehavior,
  };
}

export function formatMinorUnits(
  amount: number,
  currency: string,
  locale: string
): string {
  const normalized = currency.trim().toLowerCase();
  const safeCurrency = ISO_CURRENCY.test(normalized) ? normalized : 'usd';
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const exponent = currencyMinorUnitExponent(safeCurrency);
  const format = numberFormat(locale, {
    style: 'currency',
    currency: safeCurrency.toUpperCase(),
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  });
  const minorUnitScale = 10 ** exponent;
  assert.positive(minorUnitScale, 'currency minor unit scale must be positive');
  return format.format(safeAmount / minorUnitScale);
}
