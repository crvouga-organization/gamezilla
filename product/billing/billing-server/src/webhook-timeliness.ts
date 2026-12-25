import type { SubscriptionChange } from '@pkgs/billing-root-shared-ts/subscription';
import type { WebhookTimeliness } from '@pkgs/observability-root-shared-ts/billing-metrics';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import statement from '@pkgs/sql-root-shared-ts/sql';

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
    local.status === change.membership.status &&
    periodEndOf(local.current_period_end) === change.membership.periodEndMs &&
    Boolean(local.cancel_at_period_end) === change.membership.endsAtPeriodEnd
  );
}

export async function webhookTimeliness(
  sql: SqlClient,
  change: SubscriptionChange
): Promise<WebhookTimeliness> {
  return (await isAlreadyShown(sql, change)) ? 'late' : 'first';
}
