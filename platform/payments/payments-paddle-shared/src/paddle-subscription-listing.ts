import { isSubscriptionListed } from '@platform/payments-shared/precedence';
import type {
  SubscriptionListing,
  SubscriptionListPage,
  SubscriptionListRequest,
} from '@platform/payments-shared/subscription';
import type { PaddleApi } from './paddle-api';
import { isPaddleSubscription } from './paddle-guards';
import { toSubscription } from './paddle-subscription-fields';
import { arrayOf } from './value-guards';
import type { PaddleSubscription } from './wire';
import { PADDLE_CUSTOM_DATA } from './wire';

const PADDLE_LIVE_STATUSES = 'active,trialing,past_due';

const PADDLE_LIVE_AND_ENDED_STATUSES = `${PADDLE_LIVE_STATUSES},canceled,paused`;

function listingOf(
  paddleSubscription: PaddleSubscription,
  endedSinceMs: number | null
): SubscriptionListing | null {
  const subscription = toSubscription(paddleSubscription);
  if (
    paddleSubscription.customer_id.length === 0 ||
    !isSubscriptionListed(subscription, endedSinceMs)
  )
    return null;
  const accountId =
    paddleSubscription.custom_data?.[PADDLE_CUSTOM_DATA.accountId] ?? null;
  return {
    subscriptionId: paddleSubscription.id,
    customerId: paddleSubscription.customer_id,
    accountId:
      typeof accountId === 'string' && accountId.length > 0 ? accountId : null,
    subscription,
  };
}

function nextCursor(
  rows: readonly PaddleSubscription[],
  cursor: string | null,
  more: boolean
): string | null {
  let previous = cursor;
  for (const row of rows) {
    if (!row.id || (previous !== null && row.id <= previous))
      throw new Error('paddle: subscription cursor did not advance');
    previous = row.id;
  }
  if (more && rows.length === 0)
    throw new Error('paddle: empty subscription page with more results');
  return more ? previous : null;
}

export async function listPaddleSubscriptions(
  api: PaddleApi,
  request: SubscriptionListRequest
): Promise<SubscriptionListPage> {
  const query = new URLSearchParams({
    status:
      request.endedSinceMs === null
        ? PADDLE_LIVE_STATUSES
        : PADDLE_LIVE_AND_ENDED_STATUSES,
    order_by: 'id[ASC]',
    per_page: String(request.limit),
  });
  if (request.cursor !== null) query.set('after', request.cursor);
  if (request.customerId !== null) query.set('customer_id', request.customerId);
  const page = await api.request(
    'GET',
    `/subscriptions?${query.toString()}`,
    arrayOf(isPaddleSubscription)
  );
  if (
    request.customerId !== null &&
    page.data.some((row) => row.customer_id !== request.customerId)
  )
    throw new Error(
      'paddle: subscription listing returned a different customer'
    );
  return {
    subscriptions: page.data.flatMap((subscription) => {
      const listing = listingOf(subscription, request.endedSinceMs);
      return listing === null ? [] : [listing];
    }),
    cursor: nextCursor(
      page.data,
      request.cursor,
      page.meta?.pagination?.has_more === true
    ),
  };
}
