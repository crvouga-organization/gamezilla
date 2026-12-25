import {
  closeAccountCheckouts,
  closeAccountMembership,
} from '@libs/billing-shared-ts/account-privacy';
import {
  eraseExpiredPaymentEvidence,
  paymentRetentionEnded,
} from '@libs/billing-shared-ts/payment-evidence';
import { accountWithdrawalChanged } from '@libs/sub-shared-ts/account-privacy';
import type { SubscriptionProviders } from '@pkgs/billing-root-shared-ts/providers';
import { createLogger, type Logger } from '@pkgs/logger-shared-ts/logger';
import type { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import type { OutboxConsumerCtx } from '@pkgs/outbox-shared-ts/types';
import sql from '@pkgs/sql-root-shared-ts/sql';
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
      userActionRequired: `User must also cancel subscription in ${store}`,
    }
  );
}

async function endMembershipPaidBeforeClosing(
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
    message: closeAccountMembership({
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
          'The membership provider is unavailable; open checkouts can still be paid.'
        );
      const live = await provider.closeCheckouts(payload.customerId);
      if (live === null) return;
      await endMembershipPaidBeforeClosing(ctx, {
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
    id: 'billing-close-deleted-membership',
    on: closeAccountMembership,
    handler: async (ctx, payload) => {
      const provider = providers?.byId.get(payload.provider);
      if (provider === undefined)
        throw new Error(
          'The membership provider is unavailable; cancellation is still pending.'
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
          'Membership customer link missing; payments cannot be checked, so cancellation is still pending.'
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
