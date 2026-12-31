import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { Outbox } from '@platform/outbox-shared/outbox';
import sql, { bulk } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { CustomerLinks } from './customer-links';
import { SUBSCRIPTION_DELIVERY } from './durable-billing-ids';

type OpenSubscription = {
  readonly provider: string;
  readonly provider_subscription_id: string;
};

type ClosurePlan = {
  readonly row: OpenSubscription;
  readonly customerId: string | null;
};

async function markFeedbackDeleted(ctx: MutationCtx): Promise<void> {
  const deletedAt = (ctx.env.serverNow ?? ctx.env.now)().toISOString();
  await ctx.tx.run(
    sql`UPDATE billing_cancellation_feedback SET deleted_at = ${deletedAt} WHERE account_id = ${ctx.env.actorId}`
  );
}

function openSubscriptions(ctx: MutationCtx) {
  return ctx.tx.query(
    sql<OpenSubscription>`SELECT provider, provider_subscription_id FROM billing_subscriptions WHERE account_id = ${ctx.env.actorId} AND deleted_at IS NULL`
  );
}

async function customersFor(
  ctx: MutationCtx,
  rows: readonly OpenSubscription[]
): Promise<Map<string, string | null>> {
  const customers = new Map<string, string | null>();
  const links = new CustomerLinks(ctx.tx);
  for (const provider of new Set(rows.map((row) => row.provider))) {
    customers.set(provider, await links.customerOf(ctx.env.actorId, provider));
  }
  return customers;
}

function closurePlans(
  rows: readonly OpenSubscription[],
  customers: ReadonlyMap<string, string | null>
): ClosurePlan[] {
  return rows.map((row) => ({
    row,
    customerId: customers.get(row.provider) ?? null,
  }));
}

async function insertClosures(
  ctx: MutationCtx,
  plans: readonly ClosurePlan[],
  confirmedAt: string
): Promise<void> {
  await runSqlChunks(plans, 50, async (chunk) => {
    await ctx.tx.run(
      sql`INSERT INTO billing_account_closures (id, account_id, provider, subscription_id, customer_id, confirmed_at, cancellation_status) VALUES ${bulk(
        chunk.map((entry) => [
          `${entry.row.provider}:${entry.row.provider_subscription_id}`,
          ctx.env.actorId,
          entry.row.provider,
          entry.row.provider_subscription_id,
          entry.customerId,
          confirmedAt,
          'pending',
        ])
      )} ON CONFLICT (provider, subscription_id) DO NOTHING`
    );
  });
}

async function endSubscriptions(ctx: MutationCtx): Promise<void> {
  const deletedAt = (ctx.env.serverNow ?? ctx.env.now)().toISOString();
  await ctx.tx.run(
    sql`UPDATE billing_subscriptions SET deleted_at = ${deletedAt}, status = ${'ended'}, current_period_end = ${null}, cancel_at_period_end = ${true} WHERE account_id = ${ctx.env.actorId}`
  );
}

type CloseAccount = {
  readonly accountId: string;
  readonly provider: string;
  readonly subscriptionId: string;
  readonly customerId: string | null;
};
export const closeAccountSubscription = createMessageNamespace(
  'billing',
  'privacy'
)(
  SUBSCRIPTION_DELIVERY.closeMessage,
  (value): value is CloseAccount =>
    isPlainRecord(value) &&
    ['accountId', 'provider', 'subscriptionId'].every(
      (field) => typeof value[field] === 'string'
    ) &&
    (typeof value['customerId'] === 'string' || value['customerId'] === null)
);

type CloseCheckouts = {
  readonly accountId: string;
  readonly provider: string;
  readonly customerId: string;
  readonly confirmedAt: string;
};

export const closeAccountCheckouts = createMessageNamespace(
  'billing',
  'privacy'
)(
  'close-checkouts',
  (value): value is CloseCheckouts =>
    isPlainRecord(value) &&
    ['accountId', 'provider', 'customerId'].every(
      (field) => typeof value[field] === 'string' && value[field] !== ''
    ) &&
    typeof value['confirmedAt'] === 'string' &&
    Number.isFinite(Date.parse(value['confirmedAt']))
);

async function closeCheckoutsStillPayable(
  ctx: MutationCtx,
  confirmedAt: string
): Promise<void> {
  const accountId = ctx.env.actorId;
  const customers = await new CustomerLinks(ctx.tx).customersOf(accountId);
  for (const { provider, customerId } of customers) {
    await new Outbox(ctx).send({
      id: `billing-close-checkouts:${provider}:${customerId}:${confirmedAt}`,
      message: closeAccountCheckouts({
        accountId,
        provider,
        customerId,
        confirmedAt,
      }),
    });
  }
}

async function sendClosureMessages(
  ctx: MutationCtx,
  plans: readonly ClosurePlan[]
): Promise<void> {
  for (const { row, customerId } of plans) {
    await new Outbox(ctx).send({
      id: ctx.env.createId(),
      message: closeAccountSubscription({
        accountId: ctx.env.actorId,
        provider: row.provider,
        subscriptionId: row.provider_subscription_id,
        customerId,
      }),
    });
  }
}

export const BILLING_PRIVACY = {
  name: 'payments and subscription',
  tables: [
    'billing_cancellation_feedback',
    'billing_subscriptions',
    'billing_account_closures',
    'billing_payment_evidence',
    'billing_reconciliation_progress',
  ],
  snapshot: async ({ tx, env }, _rooms) => ({
    cancellationFeedback: await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT reason, comment, created_at, updated_at FROM billing_cancellation_feedback WHERE account_id = ${env.actorId} AND deleted_at IS NULL`
    ),
    subscriptions: await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT provider, price_key, status, current_period_end, cancel_at_period_end, credit_cents FROM billing_subscriptions WHERE account_id = ${env.actorId}`
    ),
    payments: await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT provider, paid_at, amount_minor, currency, refunded_minor FROM billing_payment_evidence WHERE account_id = ${env.actorId} AND deleted_at IS NULL`
    ),
  }),
  withdraw: async (ctx) => {
    await markFeedbackDeleted(ctx);
    const rows = await openSubscriptions(ctx);
    const confirmedAt = (ctx.env.serverNow ?? ctx.env.now)().toISOString();
    const plans = closurePlans(rows, await customersFor(ctx, rows));
    await insertClosures(ctx, plans, confirmedAt);
    await sendClosureMessages(ctx, plans);
    await closeCheckoutsStillPayable(ctx, confirmedAt);
    await endSubscriptions(ctx);
  },
  erase: async ({ tx, env }, _rooms) => {
    await tx.run(
      sql`UPDATE billing_cancellation_feedback SET account_id = ${null}, subscription_id = ${null}, reason = ${null}, comment = ${null} WHERE account_id = ${env.actorId} AND deleted_at IS NOT NULL`
    );
    await tx.run(
      sql`UPDATE billing_subscriptions SET account_id = ${null}, price_key = ${null}, current_period_end = ${null}, credit_cents = ${null}, canceled_at = ${null} WHERE account_id = ${env.actorId} AND deleted_at IS NOT NULL`
    );
  },
  withdrawalStatus: async ({ tx, env }) => {
    const pending = await tx.query(
      sql<
        Record<string, unknown>
      >`SELECT id FROM billing_account_closures WHERE account_id = ${env.actorId} AND cancellation_status <> ${'complete'} AND deleted_at IS NULL`
    );
    return pending.length > 0 ? 'pending' : 'complete';
  },
} satisfies AccountPrivacyContribution;
