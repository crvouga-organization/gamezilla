import { createLogger, type Logger } from '@platform/logger-shared/logger';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { OutboxConsumerCtx } from '@platform/outbox-shared/types';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import sql from '@platform/sql-shared/sql';
import { accountWithdrawalChanged } from '@product/app-module-shared/account-privacy';
import {
  closeAccountCheckouts,
  closeAccountSubscription,
} from '@product/billing-shared/account-privacy';
import { SUBSCRIPTION_DELIVERY } from '@product/billing-shared/durable-billing-ids';
import {
  eraseExpiredPaymentEvidence,
  paymentRetentionEnded,
} from '@product/billing-shared/payment-evidence';
import { settleDeletedAccountPayments } from './settle-deleted-payments';

const STORE_MANAGED_NAMES: Readonly<Record<string, string>> = {
  apple: 'App Store',
  google: 'Google Play',
};

function warnIfStoreManaged(
  payload: {
    readonly provider: string;
    readonly accountId: string;
    readonly subscriptionId: string;
  },
  now: () => number,
  log?: Logger
): void {
  const store = STORE_MANAGED_NAMES[payload.provider];
  if (store === undefined) return;
  const logger = log ?? createLogger({ name: 'billing', now });
  logger.warn(
    'billing account deletion: store-managed subscription requires user cancellation in store',
    {
      provider: payload.provider,
      store,
      accountId: payload.accountId,
      subscriptionId: payload.subscriptionId,
      userActionRequired: `User must also cancel their subscription in ${store}`,
    }
  );
}

async function endSubscriptionPaidBeforeClosing(
  ctx: OutboxConsumerCtx,
  paid: {
    readonly accountId: string;
    readonly provider: string;
    readonly customerId: string;
    readonly confirmedAt: string;
    readonly subscriptionId: string;
  }
): Promise<void> {
  const { accountId, provider, customerId, subscriptionId } = paid;
  const id = `${provider}:${subscriptionId}`;
  const closed = await ctx.tx.run(
    sql`INSERT INTO billing_account_closures (id, account_id, provider, subscription_id, customer_id, confirmed_at, cancellation_status) VALUES (${id}, ${accountId}, ${provider}, ${subscriptionId}, ${customerId}, ${paid.confirmedAt}, ${'pending'}) ON CONFLICT (provider, subscription_id) DO NOTHING`
  );
  if (closed.changes === 0) return;
  await new Outbox({
    tx: ctx.tx,
    env: { now: () => new Date(ctx.clock.now()), createId: ctx.createId },
  }).send({
    id: ctx.createId(),
    message: closeAccountSubscription({
      accountId,
      provider,
      subscriptionId,
      customerId,
    }),
  });
}

function registerCheckoutClosing(
  registry: OutboxConsumerRegistry,
  providers: SubscriptionProviders | null
): void {
  registry.register({
    id: 'billing-close-deleted-checkouts',
    on: closeAccountCheckouts,
    handler: async (ctx, payload) => {
      const provider = providers?.byId.get(payload.provider);
      if (provider === undefined)
        throw new Error(
          'The subscription provider is unavailable; open checkouts can still be paid.'
        );
      const live = await provider.closeCheckouts(payload.customerId);
      if (live === null) return;
      await endSubscriptionPaidBeforeClosing(ctx, {
        ...payload,
        subscriptionId: live.subscriptionId,
      });
    },
  });
}

export function registerBillingPrivacyConsumers(
  registry: OutboxConsumerRegistry,
  providers: SubscriptionProviders | null,
  log?: Logger
): void {
  registry.register({
    id: 'billing-erase-expired-payment',
    delivery: 'background',
    on: paymentRetentionEnded,
    handler: async (ctx) => {
      await eraseExpiredPaymentEvidence(ctx.tx, ctx.clock.now());
    },
  });
  registerCheckoutClosing(registry, providers);
  registry.register({
    id: SUBSCRIPTION_DELIVERY.close,
    on: closeAccountSubscription,
    handler: async (ctx, payload) => {
      const provider = providers?.byId.get(payload.provider);
      if (provider === undefined)
        throw new Error(
          'The subscription provider is unavailable; cancellation is still pending.'
        );
      const rows = await ctx.tx.query(
        sql<{
          confirmed_at: string;
        }>`SELECT confirmed_at FROM billing_account_closures WHERE provider = ${payload.provider} AND subscription_id = ${payload.subscriptionId}`
      );
      if (rows[0] === undefined)
        throw new Error('Confirmed account withdrawal missing');
      warnIfStoreManaged(payload, () => ctx.clock.now(), log);
      await provider.cancelSubscription(payload.subscriptionId);
      if (payload.customerId === null)
        throw new Error(
          'Subscription customer link missing; payments cannot be checked, so cancellation is still pending.'
        );
      await settleDeletedAccountPayments({
        tx: ctx.tx,
        provider,
        customerId: payload.customerId,
        accountId: payload.accountId,
        confirmedAtMs: Date.parse(rows[0].confirmed_at),
        nowMs: ctx.clock.now(),
      });
      await ctx.tx.run(
        sql`UPDATE billing_account_closures SET cancellation_status = ${'complete'} WHERE provider = ${payload.provider} AND subscription_id = ${payload.subscriptionId}`
      );
      await new Outbox({
        tx: ctx.tx,
        env: { now: () => new Date(ctx.clock.now()), createId: ctx.createId },
      }).send({
        id: ctx.createId(),
        message: accountWithdrawalChanged({ accountId: payload.accountId }),
      });
      return { notifyUserIds: [payload.accountId] };
    },
  });
}
