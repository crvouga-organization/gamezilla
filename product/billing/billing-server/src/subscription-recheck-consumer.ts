import type { Clock } from '@platform/clock-shared/types';
import { createLogger } from '@platform/logger-shared/logger';
import {
  defineOutboxConsumer,
  type OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import type { OutboxConsumerCtx } from '@platform/outbox-shared/types';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  SubscriptionBilling,
  SubscriptionChange,
  SubscriptionPayment,
  SubscriptionStatus,
} from '@platform/payments-shared/subscription';
import sql from '@platform/sql-shared/sql';
import { SUBSCRIPTION_DELIVERY } from '@product/billing-shared/durable-billing-ids';
import { recordPaymentEvidence } from '@product/billing-shared/payment-evidence';
import {
  SUBSCRIPTION_RECHECK_MIN_INTERVAL_MS,
  type SubscriptionRecheckTarget,
  scheduleSubscriptionRecheckAt,
  subscriptionRecheckAtMs,
  subscriptionRecheckDue,
} from '@product/billing-shared/subscription-recheck';

import { transactWithin } from './billing-changes';
import { BillingSubscriptionRepository } from './billing-subscription-repository';
import type { SubscriptionReconciliation } from './reconcile-subscription-change';
import {
  reconciledAccounts,
  reconcileSubscriptionChange,
} from './reconcile-subscription-change';

export const SUBSCRIPTION_RECHECK_CONSUMER = SUBSCRIPTION_DELIVERY.recheck;

function billingLog(clock: Clock) {
  return createLogger({ name: 'billing', now: () => clock.now() });
}

async function checkAgainLater(
  ctx: OutboxConsumerCtx,
  target: SubscriptionRecheckTarget,
  reason: 'unverifiable' | 'provider_unavailable'
): Promise<readonly string[]> {
  const nowMs = ctx.clock.now();
  const tracked = await new BillingSubscriptionRepository(
    ctx.tx,
    ctx.clock
  ).trackUnconfirmed(target);
  await scheduleSubscriptionRecheckAt(ctx.tx, target, {
    atMs: nowMs + SUBSCRIPTION_RECHECK_MIN_INTERVAL_MS,
    nowMs,
  });
  billingLog(ctx.clock).warn('billing subscription not rechecked; kept as is', {
    provider: target.provider,
    reason,
  });
  return tracked;
}

function notifyTracked(
  accountIds: readonly string[]
): { readonly notifyUserIds: readonly string[] } | undefined {
  return accountIds.length === 0 ? undefined : { notifyUserIds: accountIds };
}

async function scheduleSuccessorRecheck(
  ctx: OutboxConsumerCtx,
  target: SubscriptionRecheckTarget
): Promise<void> {
  const rows = await ctx.tx.query(sql<{
    status: SubscriptionStatus;
    current_period_end: string | Date | null;
  }>`
    SELECT status, current_period_end
      FROM billing_subscriptions
     WHERE id = ${`${target.provider}:${target.subscriptionId}`}
       AND deleted_at IS NULL
  `);
  const row = rows[0];
  if (row === undefined) return;
  const nowMs = ctx.clock.now();
  const atMs = subscriptionRecheckAtMs(
    {
      status: row.status,
      periodEndMs:
        row.current_period_end === null
          ? null
          : new Date(row.current_period_end).getTime(),
    },
    nowMs
  );
  if (atMs !== null)
    await scheduleSubscriptionRecheckAt(ctx.tx, target, { atMs, nowMs });
}

type PreparedRecheck =
  | { readonly kind: 'provider_unavailable' }
  | { readonly kind: 'unverifiable' }
  | {
      readonly kind: 'ready';
      readonly provider: SubscriptionBilling;
      readonly change: SubscriptionChange;
      readonly readAtMs: number;
      readonly payments: readonly SubscriptionPayment[];
    };

async function prepareRecheck(
  providers: SubscriptionProviders | null,
  target: SubscriptionRecheckTarget,
  readAtMs: number
): Promise<PreparedRecheck> {
  const provider = providers?.byId.get(target.provider);
  if (provider === undefined) return { kind: 'provider_unavailable' };
  const change = await provider.readSubscription(target.subscriptionId);
  if (change === null || change.provider !== provider.provider) {
    return { kind: 'unverifiable' };
  }
  const payments = await provider.readPayments(change.customerId);
  return { kind: 'ready', provider, change, readAtMs, payments };
}

function cachedProvider(
  provider: SubscriptionBilling,
  customerId: string,
  payments: readonly SubscriptionPayment[]
): SubscriptionBilling {
  return {
    ...provider,
    readPayments: (cid) =>
      cid === customerId
        ? Promise.resolve(payments)
        : provider.readPayments(cid),
  };
}

async function applyPreparedRecheck(
  ctx: OutboxConsumerCtx,
  prepared: Extract<PreparedRecheck, { kind: 'ready' }>
): Promise<SubscriptionReconciliation | null> {
  const cached = cachedProvider(
    prepared.provider,
    prepared.change.customerId,
    prepared.payments
  );
  const reconciliation = await reconcileSubscriptionChange({
    transact: transactWithin(ctx.tx),
    clock: ctx.clock,
    createId: ctx.createId,
    provider: cached,
    change: prepared.change,
    readAtMs: prepared.readAtMs,
    read: () => Promise.resolve(prepared.change),
    accountHint: null,
  });
  if (reconciliation.kind === 'unowned') return null;
  if (reconciliation.kind === 'projected' && reconciliation.applied)
    await recordPaymentEvidence(
      ctx.tx,
      reconciliation.accountId,
      prepared.provider.provider,
      {
        payments: prepared.payments,
        nowMs: ctx.clock.now(),
      }
    );
  billingLog(ctx.clock).info('billing subscription rechecked', {
    provider: prepared.change.provider,
    status: prepared.change.subscription.status,
    outcome: reconciliation.kind,
  });
  return reconciliation;
}

export function registerSubscriptionRecheck(
  registry: OutboxConsumerRegistry,
  providers: SubscriptionProviders | null
): void {
  registry.register(
    defineOutboxConsumer({
      id: SUBSCRIPTION_RECHECK_CONSUMER,
      delivery: 'background',
      on: subscriptionRecheckDue,
      prepare: (ctx, payload) =>
        prepareRecheck(providers, payload, ctx.clock.now()),
      handler: async (ctx, payload, prepared) => {
        if (prepared.kind !== 'ready') {
          return notifyTracked(
            await checkAgainLater(ctx, payload, prepared.kind)
          );
        }
        const reconciliation = await applyPreparedRecheck(ctx, prepared);
        if (reconciliation === null) {
          return notifyTracked(
            await checkAgainLater(ctx, payload, 'unverifiable')
          );
        }
        await scheduleSuccessorRecheck(ctx, payload);
        const accountIds = reconciledAccounts(reconciliation);
        return accountIds.length > 0
          ? { notifyUserIds: accountIds }
          : undefined;
      },
    })
  );
}
