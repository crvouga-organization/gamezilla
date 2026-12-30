import type { WebhookTimeliness } from '@platform/observability-shared/billing-metrics';
import type { SubscriptionChange } from '@platform/payments-shared/subscription';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import statement from '@platform/sql-shared/sql';

type Projection = {
  readonly price_key: string | null;
  readonly status: string;
  readonly current_period_end: string | Date | null;
  readonly cancel_at_period_end: number | boolean;
};

function periodEndOf(value: Projection['current_period_end']): number | null {
  return value === null ? null : new Date(value).getTime();
}

export async function isAlreadyShown(
  db: Pick<SqlTx, 'query'>,
  change: SubscriptionChange
): Promise<boolean> {
  const [local] = await db.query(
    statement<Projection>`SELECT price_key, status, current_period_end, cancel_at_period_end FROM billing_subscriptions WHERE id = ${`${change.provider}:${change.subscriptionId}`} AND deleted_at IS NULL LIMIT 1`
  );
  return (
    local !== undefined &&
    local.price_key === change.offerPriceKey &&
    local.status === change.subscription.status &&
    periodEndOf(local.current_period_end) === change.subscription.periodEndMs &&
    Boolean(local.cancel_at_period_end) === change.subscription.endsAtPeriodEnd
  );
}

export async function webhookTimeliness(
  sql: SqlClient,
  change: SubscriptionChange
): Promise<WebhookTimeliness> {
  return (await isAlreadyShown(sql, change)) ? 'late' : 'first';
}
