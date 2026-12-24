import type { SubscriptionOffer } from './offer';
import type { SubscriptionBilling } from './subscription';

export type SubscriptionProviders = {
  readonly checkout: SubscriptionBilling;
  readonly byId: ReadonlyMap<string, SubscriptionBilling>;
};

const PROVIDER_ID = /^[a-z][a-z0-9-]{0,31}$/;

export function isSubscriptionProviderId(value: string): boolean {
  return PROVIDER_ID.test(value);
}

export function createSubscriptionProviders(args: {
  readonly all: readonly SubscriptionBilling[];
  readonly checkout: string;
}): SubscriptionProviders {
  const byId = new Map<string, SubscriptionBilling>();
  for (const billing of args.all) {
    if (!isSubscriptionProviderId(billing.provider)) {
      throw new Error(
        `billing: provider id '${billing.provider}' must be a lowercase slug`
      );
    }
    if (byId.has(billing.provider)) {
      throw new Error(
        `billing: two adapters claim provider id '${billing.provider}'`
      );
    }
    byId.set(billing.provider, billing);
  }
  const checkout = byId.get(args.checkout);
  if (checkout === undefined) {
    const known = [...byId.keys()].join(', ') || '(none)';
    throw new Error(
      `billing: checkout provider '${args.checkout}' is not configured (configured: ${known})`
    );
  }
  return { checkout, byId };
}

export function subscriptionCallbackPath(
  offer: SubscriptionOffer,
  provider: string
): string {
  if (!isSubscriptionProviderId(provider)) {
    throw new Error(
      `billing: provider id '${provider}' must be a lowercase slug`
    );
  }
  return `${offer.callbackPath}/${provider}`;
}
