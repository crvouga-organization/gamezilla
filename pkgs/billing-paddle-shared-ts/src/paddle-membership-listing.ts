import type {
  MembershipListing,
  MembershipListPage,
  MembershipListRequest,
} from '@pkgs/billing-root-shared-ts/membership';
import { isMembershipListed } from '@pkgs/billing-root-shared-ts/precedence';
import type { PaddleApi } from './paddle-api';
import { arrayOf, isPaddleSubscription } from './paddle-guards';
import { toMembership } from './paddle-subscription-fields';
import type { PaddleSubscription } from './wire';
import { PADDLE_CUSTOM_DATA } from './wire';

const PADDLE_LIVE_STATUSES = 'active,trialing,past_due';

const PADDLE_LIVE_AND_ENDED_STATUSES = `${PADDLE_LIVE_STATUSES},canceled,paused`;

function listingOf(
  subscription: PaddleSubscription,
  endedSinceMs: number | null
): MembershipListing | null {
  const membership = toMembership(subscription, 'status');
  if (
    subscription.customer_id.length === 0 ||
    !isMembershipListed(membership, endedSinceMs)
  )
    return null;
  const accountId =
    subscription.custom_data?.[PADDLE_CUSTOM_DATA.accountId] ?? null;
  return {
    subscriptionId: subscription.id,
    customerId: subscription.customer_id,
    accountId:
      typeof accountId === 'string' && accountId.length > 0 ? accountId : null,
    membership,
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
      throw new Error('paddle: membership cursor did not advance');
    previous = row.id;
  }
  if (more && rows.length === 0)
    throw new Error('paddle: empty membership page with more results');
  return more ? previous : null;
}

export async function listPaddleMemberships(
  api: PaddleApi,
  request: MembershipListRequest
): Promise<MembershipListPage> {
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
    throw new Error('paddle: membership listing returned a different customer');
  return {
    memberships: page.data.flatMap((subscription) => {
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
