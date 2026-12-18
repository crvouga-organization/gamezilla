import {
  ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT,
  shareAccountSubscriptionsRead,
} from '@libs/permissions-shared-ts/read-access';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';

const MY_SUBSCRIPTION_LIMIT = 10;

type Row = Record<string, unknown>;

function projectSubscriptionRow(row: Row): Row {
  return {
    id: row['id'],
    account_id: row['account_id'],
    provider: row['provider'],
    provider_subscription_id: row['provider_subscription_id'],
    price_key: row['price_key'],
    status: row['status'],
    current_period_end: row['current_period_end'],
    cancel_at_period_end: row['cancel_at_period_end'],
    credit_cents: row['credit_cents'],
    canceled_at: row['canceled_at'],
    confirmed_at: row['confirmed_at'],
    deleted_at: row['deleted_at'],
  };
}

function compareId(a: Row, b: Row): number {
  const left = String(a['id'] ?? '');
  const right = String(b['id'] ?? '');
  return left < right ? -1 : left > right ? 1 : 0;
}

export const mySubscription = defineQuery({
  name: 'mySubscription',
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
            status, current_period_end, cancel_at_period_end, credit_cents, canceled_at,
            confirmed_at, updated_at, deleted_at
          FROM billing_subscriptions
          WHERE account_id = ${account}
          ORDER BY id`)
    );
    if (shared.length <= ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT) {
      return {
        billing_subscriptions: [...shared]
          .sort(compareId)
          .slice(0, MY_SUBSCRIPTION_LIMIT + 1)
          .map(projectSubscriptionRow),
      };
    }
    const rows = await ctx.db.query(sql`
      SELECT
        id, account_id, provider, provider_subscription_id, price_key,
        status, current_period_end, cancel_at_period_end, credit_cents, canceled_at,
        confirmed_at,
        deleted_at
      FROM billing_subscriptions
      WHERE account_id = ${account}
      ORDER BY id`);
    return { billing_subscriptions: rows };
  },
});
