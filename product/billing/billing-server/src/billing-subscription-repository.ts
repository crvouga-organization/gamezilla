import type { Clock } from '@platform/clock-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { subscriptionProjectedEvent } from '@product/billing-shared/telemetry';
import { telemetrySubjectId } from '@product/infra-observability-shared/domain-event';

export type SubscriptionProjection = {
  readonly provider: string;
  readonly accountId: string;
  readonly subscriptionId: string;
  readonly offerPriceKey: string | null;
  readonly currency?: string | null;
  readonly unitAmountMinor?: number | null;
  readonly priceVersion?: string | null;
  readonly providerPriceId?: string | null;
  readonly status: string;
  readonly periodEndMs: number | null;
  readonly endsAtPeriodEnd: boolean;
  readonly creditCents: number | null;
  readonly disputedAtMs?: number | null;
  readonly readAtMs: number;
};

function canceledAtFragment(projection: SubscriptionProjection) {
  if (projection.endsAtPeriodEnd)
    return sql`COALESCE(billing_subscriptions.canceled_at, EXCLUDED.canceled_at)`;
  if (projection.status === 'ended')
    return sql`billing_subscriptions.canceled_at`;
  return sql`NULL`;
}

function disputedAtFragment(projection: SubscriptionProjection) {
  return projection.disputedAtMs === undefined
    ? sql`billing_subscriptions.disputed_at`
    : sql`EXCLUDED.disputed_at`;
}

function isoOrNull(ms: number | null | undefined): string | null {
  return ms == null ? null : new Date(ms).toISOString();
}

function upsertStatement(
  projection: SubscriptionProjection,
  nowIso: string,
  canceledAt: ReturnType<typeof canceledAtFragment>
) {
  const periodEnd = isoOrNull(projection.periodEndMs);
  const disputedAt = isoOrNull(projection.disputedAtMs);
  const readAt = new Date(projection.readAtMs).toISOString();
  return sql<void>`
    INSERT INTO billing_subscriptions (
      id, created_at, updated_at, deleted_at,
      account_id, provider, provider_subscription_id, price_key,
      currency, unit_amount_minor, price_version, provider_price_id,
      status, current_period_end, cancel_at_period_end, credit_cents, canceled_at,
      disputed_at, confirmed_at, read_at
    )
    SELECT
      ${`${projection.provider}:${projection.subscriptionId}`},
      ${nowIso}, ${nowIso}, ${null},
      ${projection.accountId},
      ${projection.provider},
      ${projection.subscriptionId},
      ${projection.offerPriceKey},
      ${projection.currency ?? null},
      ${projection.unitAmountMinor ?? null},
      ${projection.priceVersion ?? null},
      ${projection.providerPriceId ?? null},
      ${projection.status},
      ${periodEnd},
      ${projection.endsAtPeriodEnd ? 1 : 0},
      ${projection.creditCents},
      ${projection.endsAtPeriodEnd ? nowIso : null},
      ${disputedAt},
      ${readAt},
      ${readAt}
    WHERE NOT EXISTS (
      SELECT 1 FROM billing_account_closures
      WHERE account_id = ${projection.accountId}
    )
    ON CONFLICT (id) DO UPDATE SET
      updated_at = EXCLUDED.updated_at,
      account_id = EXCLUDED.account_id,
      provider = EXCLUDED.provider,
      price_key = EXCLUDED.price_key,
      currency = COALESCE(EXCLUDED.currency, billing_subscriptions.currency),
      unit_amount_minor = COALESCE(EXCLUDED.unit_amount_minor, billing_subscriptions.unit_amount_minor),
      price_version = COALESCE(EXCLUDED.price_version, billing_subscriptions.price_version),
      provider_price_id = COALESCE(EXCLUDED.provider_price_id, billing_subscriptions.provider_price_id),
      status = EXCLUDED.status,
      current_period_end = EXCLUDED.current_period_end,
      cancel_at_period_end = EXCLUDED.cancel_at_period_end,
      canceled_at = ${canceledAt},
      disputed_at = ${disputedAtFragment(projection)},
      credit_cents = COALESCE(EXCLUDED.credit_cents, billing_subscriptions.credit_cents),
      confirmed_at = EXCLUDED.confirmed_at,
      read_at = EXCLUDED.read_at
    WHERE billing_subscriptions.deleted_at IS NULL
      AND (billing_subscriptions.read_at IS NULL OR billing_subscriptions.read_at <= EXCLUDED.read_at)
  `;
}

function projectionSubjectId(projection: SubscriptionProjection): string {
  return telemetrySubjectId(
    JSON.stringify([
      projection.provider,
      projection.accountId,
      projection.subscriptionId,
      projection.offerPriceKey,
      projection.currency ?? null,
      projection.unitAmountMinor ?? null,
      projection.priceVersion ?? null,
      projection.providerPriceId ?? null,
      projection.status,
      projection.periodEndMs,
      projection.endsAtPeriodEnd,
      projection.creditCents,
      projection.disputedAtMs ?? null,
    ])
  );
}

function projectionAttributes(projection: SubscriptionProjection) {
  return {
    'subscription.id': telemetrySubjectId(
      `${projection.provider}:${projection.subscriptionId}`
    ),
    'subscription.status': projection.status,
    'subscription.cancel_at_period_end': projection.endsAtPeriodEnd,
  };
}

export class BillingSubscriptionRepository {
  constructor(
    private readonly tx: SqlTx,
    private readonly clock: Clock
  ) {}

  async upsert(projection: SubscriptionProjection): Promise<boolean> {
    const nowIso = new Date(this.clock.now()).toISOString();
    const result = await this.tx.run(
      upsertStatement(projection, nowIso, canceledAtFragment(projection))
    );
    if (result.changes > 0) await this.enqueueProjected(projection, nowIso);
    return result.changes > 0;
  }

  private async enqueueProjected(
    projection: SubscriptionProjection,
    nowIso: string
  ): Promise<void> {
    await subscriptionProjectedEvent.outbox.enqueue(
      {
        tx: this.tx,
        env: {
          now: () => new Date(nowIso),
          createId: () => projection.subscriptionId,
        },
      },
      {
        envelope: {
          id: projectionSubjectId(projection),
          occurredAtMs: Date.parse(nowIso),
        },
        attributes: projectionAttributes(projection),
      }
    );
  }

  async trackUnconfirmed(target: {
    readonly provider: string;
    readonly subscriptionId: string;
  }): Promise<readonly string[]> {
    const nowIso = new Date(this.clock.now()).toISOString();
    const rows = await this.tx.query<{ readonly account_id: string }>(sql<{
      readonly account_id: string;
    }>`
      UPDATE billing_subscriptions
      SET confirmed_at = ${nowIso}, updated_at = ${nowIso}
      WHERE provider = ${target.provider}
        AND provider_subscription_id = ${target.subscriptionId}
        AND confirmed_at IS NULL
        AND deleted_at IS NULL
      RETURNING account_id
    `);
    return rows.map((row) => row.account_id);
  }
}
