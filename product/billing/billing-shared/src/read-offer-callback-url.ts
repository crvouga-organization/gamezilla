import type { SubscriptionProviderEnv } from '@platform/payments-shared/provider-module';
import { subscriptionCallbackPath } from '@platform/payments-shared/providers';
import { BILLING_API_ORIGIN_SECRET } from './secret-names';
import { SUBSCRIPTION_OFFER } from './subscription-offer';

export async function readOfferCallbackUrl(
  readSecret: SubscriptionProviderEnv['readSecret'],
  provider: string
): Promise<string | null> {
  const raw = (await readSecret(BILLING_API_ORIGIN_SECRET))?.trim();
  if (typeof raw !== 'string' || raw.length === 0) return null;
  return `${raw.replace(/\/$/, '')}${subscriptionCallbackPath(SUBSCRIPTION_OFFER, provider)}`;
}
