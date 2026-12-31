import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT,
  shareAccountSubscriptionsRead,
} from '@product/permissions-shared/read-access';

const MY_SUBSCRIPTION_LIMIT = ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT;

type Row = Record<string, unknown>;

function projectSubscriptionRow(row: Row): Row {
  return {
    id: row['id'],
    account_id: row['account_id'],
    provider: row['provider'],
    provider_subscription_id: row['provider_subscription_id'],
    price_key: row['price_key'],
    currency: row['currency'] ?? null,
    unit_amount_minor: row['unit_amount_minor'] ?? null,
    price_version: row['price_version'] ?? null,
    provider_price_id: row['provider_price_id'] ?? null,
    status: row['status'],
    current_period_end: row['current_period_end'],
    cancel_at_period_end: row['cancel_at_period_end'],
    credit_cents: row['credit_cents'],
    canceled_at: row['canceled_at'],
    disputed_at: row['disputed_at'] ?? null,
    confirmed_at: row['confirmed_at'],
    deleted_at: row['deleted_at'],
  };
}

function compareTextAsc(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function compareRecencyThenId(a: Row, b: Row): number {
  const leftUpdated = a['updated_at'] == null ? '' : String(a['updated_at']);
  const rightUpdated = b['updated_at'] == null ? '' : String(b['updated_at']);
  if (leftUpdated !== rightUpdated) {
    if (leftUpdated === '') return 1;
    if (rightUpdated === '') return -1;
    return compareTextAsc(rightUpdated, leftUpdated);
  }
  return compareTextAsc(String(a['id'] ?? ''), String(b['id'] ?? ''));
}

export const mySubscription = defineQuery({
  hydrates: ['billing_subscriptions'],
  name: 'mySubscription',
  changesWith: 'owner',
  heldByNewOwner: true,
  limit: MY_SUBSCRIPTION_LIMIT,
  async run(ctx) {
    const account = ctx.env.actorId;
    const shared = await shareAccountSubscriptionsRead(
      ctx.db,
      account,
      MY_SUBSCRIPTION_LIMIT,
      () =>
        ctx.db.query(sql`
          SELECT
            id, account_id, provider, provider_subscription_id, price_key,
            currency, unit_amount_minor, price_version, provider_price_id,
            status, current_period_end, cancel_at_period_end, credit_cents, canceled_at,
            disputed_at, confirmed_at, updated_at, deleted_at
          FROM billing_subscriptions
          WHERE account_id = ${account}
          ORDER BY updated_at DESC NULLS LAST, id ASC`)
    );
    if (shared.length <= ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT) {
      return {
        billing_subscriptions: [...shared]
          .sort(compareRecencyThenId)
          .slice(0, MY_SUBSCRIPTION_LIMIT + 1)
          .map(projectSubscriptionRow),
      };
    }
    const rows = await ctx.db.query(sql`
      SELECT
        id, account_id, provider, provider_subscription_id, price_key,
        currency, unit_amount_minor, price_version, provider_price_id,
        status, current_period_end, cancel_at_period_end, credit_cents, canceled_at,
        disputed_at, confirmed_at,
        deleted_at
      FROM billing_subscriptions
      WHERE account_id = ${account}
      ORDER BY updated_at DESC NULLS LAST, id ASC`);
    return { billing_subscriptions: rows };
  },
});
