import type { SubscriptionProviders } from './providers';
import type {
  PaidCheckout,
  SubscriptionBilling,
  SubscriptionChange,
} from './subscription';

type ProviderDiscoveryPage<Key> = {
  readonly keys: readonly Key[];
  readonly next: string | null;
};

export type ProviderRead<Key, Fact> = {
  readonly authority: string;
  readonly readAuthoritative: (key: Key) => Promise<Fact | null>;
  readonly discover?: (
    cursor: string | null
  ) => Promise<ProviderDiscoveryPage<Key>>;
};

const SUBSCRIPTION_DISCOVERY_SOURCE_PAGE = 100;

type SubscriptionCursor = {
  readonly provider: string;
  readonly cursor: string | null;
};

function isSubscriptionCursor(value: unknown): value is SubscriptionCursor {
  return (
    typeof value === 'object' &&
    value !== null &&
    'provider' in value &&
    typeof value.provider === 'string' &&
    'cursor' in value &&
    (typeof value.cursor === 'string' || value.cursor === null)
  );
}

function readSubscriptionCursor(
  providers: readonly string[],
  cursor: string | null
): SubscriptionCursor | null {
  if (cursor === null) {
    const first = providers[0];
    return first === undefined ? null : { provider: first, cursor: null };
  }
  const parsed: unknown = JSON.parse(cursor);
  if (!isSubscriptionCursor(parsed)) {
    throw new Error('billing: discovery cursor is malformed');
  }
  if (!providers.includes(parsed.provider)) {
    throw new Error(`billing: discovery cursor names '${parsed.provider}'`);
  }
  return parsed;
}

async function discoverSubscriptions(
  providers: SubscriptionProviders | null,
  cursor: string | null
): Promise<ProviderDiscoveryPage<SubscriptionKey>> {
  const ids = [...(providers?.byId.keys() ?? [])];
  const at = readSubscriptionCursor(ids, cursor);
  if (at === null) return { keys: [], next: null };
  const page = await configured(providers, at.provider).listSubscriptions({
    cursor: at.cursor,
    limit: SUBSCRIPTION_DISCOVERY_SOURCE_PAGE,
    endedSinceMs: null,
    customerId: null,
  });
  const following = ids[ids.indexOf(at.provider) + 1];
  const next: SubscriptionCursor | null =
    page.cursor !== null
      ? { provider: at.provider, cursor: page.cursor }
      : following === undefined
        ? null
        : { provider: following, cursor: null };
  return {
    keys: page.subscriptions.map((listing) => ({
      provider: at.provider,
      customerId: listing.customerId,
    })),
    next: next === null ? null : JSON.stringify(next),
  };
}

export type SubscriptionKey = {
  readonly provider: string;
  readonly customerId: string;
};

function configured(
  providers: SubscriptionProviders | null,
  provider: string
): SubscriptionBilling {
  const billing = providers?.byId.get(provider);
  if (billing === undefined) {
    throw new Error(`billing: provider '${provider}' is not configured`);
  }
  return billing;
}

export function subscriptionSource(
  providers: SubscriptionProviders | null
): ProviderRead<SubscriptionKey, SubscriptionChange> {
  return {
    authority: 'the billing provider’s live subscription',
    readAuthoritative: async (key) =>
      await configured(providers, key.provider).readLiveSubscription(
        key.customerId
      ),
    discover: (cursor) => discoverSubscriptions(providers, cursor),
  };
}

export function paidCheckoutSource(
  providers: SubscriptionProviders | null
): ProviderRead<string, PaidCheckout> {
  return {
    authority: 'the checkout provider’s paid checkout session',
    readAuthoritative: async (sessionId) => {
      if (providers === null) {
        throw new Error('billing: no checkout provider is configured');
      }
      return await providers.checkout.readPaidCheckout(sessionId);
    },
  };
}
