export type SubscriptionStatus =
  | 'incomplete'
  | 'trialing'
  | 'active'
  | 'delinquent'
  | 'ended';

export type Subscription = {
  readonly periodEndMs: number | null;
  readonly endsAtPeriodEnd: boolean;
  readonly status: SubscriptionStatus;
};

export type SubscriptionChange = {
  readonly provider: string;
  readonly customerId: string;
  readonly subscriptionId: string;
  readonly offerPriceKey: string | null;
  readonly subscription: Subscription;
  readonly creditCents?: number;
  readonly currency?: string | null;
  readonly unitAmountMinor?: number | null;
  readonly priceVersion?: string | null;
  readonly providerPriceId?: string | null;
  readonly disputedAtMs?: number | null;
  readonly changedAtMs?: number;
};

export type StartCheckoutInput = {
  readonly accountId: string;
  readonly customerId: string | null;
  readonly email: string | null;
  readonly returnUrl: string;
  readonly priceKey?: string;
  readonly currency?: string;
  readonly trialEligible?: boolean;
  readonly promotionCode?: string;
};

export type PaidCheckout = {
  readonly accountId: string | null;
  readonly change: SubscriptionChange;
};

export type StartCheckoutResult =
  | {
      readonly kind: 'checkout';
      readonly customerId: string;
      readonly url: string;
    }
  | {
      readonly kind: 'live_subscription';
      readonly customerId: string;
      readonly change: SubscriptionChange;
    };

export type OpenPortalInput = {
  readonly accountId: string;
  readonly customerId: string;
  readonly returnUrl: string;
};

export type ReadCallbackInput = {
  readonly headers: Headers;
  readonly rawBody: string;
};

export type SubscriptionPayment = {
  readonly id: string;
  readonly paidAtMs: number;
  readonly amountMinor: number;
  readonly currency: string;
  readonly refundedMinor: number;
};

export type CallbackResult =
  | { readonly kind: 'unverified' }
  | { readonly kind: 'ignored' }
  | {
      readonly kind: 'payments';
      readonly provider: string;
      readonly customerId: string;
      readonly paidAtMs: number;
      readonly eventId?: string;
    }
  | ({
      readonly kind: 'subscription';
      readonly eventId?: string;
    } & SubscriptionChange);

export type SubscriptionListing = {
  readonly subscriptionId: string;
  readonly customerId: string;
  readonly accountId: string | null;
  readonly subscription: Subscription;
};

export type SubscriptionListRequest = {
  readonly cursor: string | null;
  readonly limit: number;
  readonly endedSinceMs: number | null;
  readonly customerId: string | null;
};

export type SubscriptionListPage = {
  readonly subscriptions: readonly SubscriptionListing[];
  readonly cursor: string | null;
};

export interface SubscriptionBilling {
  readonly provider: string;
  cancelSubscription(subscriptionId: string): Promise<void>;
  readPayments(customerId: string): Promise<readonly SubscriptionPayment[]>;
  refundPayment(paymentId: string): Promise<void>;
  startCheckout(input: StartCheckoutInput): Promise<StartCheckoutResult>;
  closeCheckouts(customerId: string): Promise<SubscriptionChange | null>;
  readLiveSubscription(customerId: string): Promise<SubscriptionChange | null>;
  openPortal(input: OpenPortalInput): Promise<{ readonly url: string }>;
  readCallback(input: ReadCallbackInput): Promise<CallbackResult>;
  readSubscription(subscriptionId: string): Promise<SubscriptionChange | null>;
  listSubscriptions(
    request: SubscriptionListRequest
  ): Promise<SubscriptionListPage>;
  readPaidCheckout(sessionId: string): Promise<PaidCheckout | null>;
  acknowledgePaidCheckout?(sessionId: string): Promise<void>;
}

export function changedAt(times: readonly (number | null)[]): {
  readonly changedAtMs?: number;
} {
  const known = times.filter(
    (time): time is number => time !== null && Number.isFinite(time)
  );
  return known.length === 0 ? {} : { changedAtMs: Math.max(...known) };
}

export const CHECKOUT_RETURN_PARAM = 'checkout';
const CHECKOUT_RETURN_PAID = 'paid';

export const CHECKOUT_SESSION_PARAM = 'session_id';

const STRIPE_SESSION_TOKEN = '{CHECKOUT_SESSION_ID}';

function paidCheckoutReturnUrl(returnUrl: string): string {
  const url = new URL(returnUrl);
  url.searchParams.set(CHECKOUT_RETURN_PARAM, CHECKOUT_RETURN_PAID);
  return url.toString();
}

export function stripePaidCheckoutReturnUrl(returnUrl: string): string {
  const marked = paidCheckoutReturnUrl(returnUrl);
  const join = marked.includes('?') ? '&' : '?';
  return `${marked}${join}${CHECKOUT_SESSION_PARAM}=${STRIPE_SESSION_TOKEN}`;
}

export function isPaidCheckoutReturn(value: string | undefined): boolean {
  return value === CHECKOUT_RETURN_PAID;
}
