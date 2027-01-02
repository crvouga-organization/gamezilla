import type { SubscriptionOffer } from './offer';
import type { SubscriptionBilling } from './subscription';

export type SubscriptionProviders = {
  readonly checkout: SubscriptionBilling;
  readonly testCheckout?: SubscriptionBilling;
  readonly requireTestCheckoutForSynthetic?: boolean;
  readonly byId: ReadonlyMap<string, SubscriptionBilling>;
};

const PROVIDER_ID = /^[a-z][a-z0-9-]{0,31}$/;

export function isSubscriptionProviderId(value: string): boolean {
  return PROVIDER_ID.test(value);
}

export function isTestSubscriptionProvider(
  providers: SubscriptionProviders,
  providerId: string
): boolean {
  return providers.testCheckout?.provider === providerId;
}

function indexProviders(
  all: readonly SubscriptionBilling[]
): ReadonlyMap<string, SubscriptionBilling> {
  const byId = new Map<string, SubscriptionBilling>();
  for (const billing of all) {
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
  return byId;
}

function requireProvider(
  byId: ReadonlyMap<string, SubscriptionBilling>,
  id: string,
  role: string
): SubscriptionBilling {
  const found = byId.get(id);
  if (found !== undefined) return found;
  const known = [...byId.keys()].join(', ') || '(none)';
  throw new Error(
    `billing: ${role} provider '${id}' is not configured (configured: ${known})`
  );
}

export function createSubscriptionProviders(args: {
  readonly all: readonly SubscriptionBilling[];
  readonly checkout: string;
  readonly testCheckout?: string;
  readonly requireTestCheckoutForSynthetic?: boolean;
}): SubscriptionProviders {
  const byId = indexProviders(args.all);
  const checkout = requireProvider(byId, args.checkout, 'checkout');
  let testCheckout: SubscriptionBilling | undefined;
  if (args.testCheckout !== undefined) {
    if (args.testCheckout === args.checkout) {
      throw new Error(
        `billing: test checkout provider '${args.testCheckout}' must be a distinct instance from checkout`
      );
    }
    testCheckout = requireProvider(byId, args.testCheckout, 'test checkout');
  }
  return {
    checkout,
    ...(testCheckout === undefined ? {} : { testCheckout }),
    ...(args.requireTestCheckoutForSynthetic === undefined
      ? {}
      : {
          requireTestCheckoutForSynthetic: args.requireTestCheckoutForSynthetic,
        }),
    byId,
  };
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
