import { isSubscriptionListed } from '@pkgs/billing-root-shared-ts/precedence';
import type {
  SubscriptionListing,
  SubscriptionListPage,
  SubscriptionListRequest,
} from '@pkgs/billing-root-shared-ts/subscription';
import type Stripe from 'stripe';
import {
  asRecord,
  readId,
  readString,
  toSubscription,
} from './stripe-subscription-fields';

export const STRIPE_ACCOUNT_METADATA_KEY = 'accountId';

function listingOf(
  stripeSubscription: Stripe.Subscription,
  endedSinceMs: number | null
): SubscriptionListing | null {
  const record = asRecord(stripeSubscription);
  if (record === null) return null;
  const subscription = toSubscription(record, false);
  const customerId = readId(record, 'customer');
  if (customerId === null || !isSubscriptionListed(subscription, endedSinceMs))
    return null;
  const metadata = asRecord(record['metadata']);
  return {
    subscriptionId: stripeSubscription.id,
    customerId,
    accountId:
      metadata === null
        ? null
        : readString(metadata, STRIPE_ACCOUNT_METADATA_KEY),
    subscription,
  };
}

export async function listStripeSubscriptions(
  stripe: Stripe,
  request: SubscriptionListRequest
): Promise<SubscriptionListPage> {
  const page = await stripe.subscriptions.list({
    limit: request.limit,
    ...(request.customerId === null ? {} : { customer: request.customerId }),
    ...(request.endedSinceMs === null ? {} : { status: 'all' as const }),
    ...(request.cursor === null ? {} : { starting_after: request.cursor }),
  });
  const last = page.data.at(-1);
  return {
    subscriptions: page.data.flatMap((subscription) => {
      const listing = listingOf(subscription, request.endedSinceMs);
      return listing === null ? [] : [listing];
    }),
    cursor: page.has_more && last !== undefined ? last.id : null,
  };
}
