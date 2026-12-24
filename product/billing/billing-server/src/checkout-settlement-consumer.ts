import {
  CHECKOUT_OPEN_MS,
  checkoutSettlementDue,
  type PendingCheckout,
  recordPendingCheckout,
} from '@product/billing-shared/checkout-settlement';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  SubscriptionBilling,
  SubscriptionChange,
} from '@platform/payments-shared/subscription';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { OutboxConsumerCtx } from '@platform/outbox-shared/types';
import { transactWithin } from './apply-membership-change';
import {
  reconciledAccounts,
  reconcileMembershipChange,
} from './reconcile-membership-change';

export const CHECKOUT_SETTLEMENT_CONSUMER = 'billing-checkout-settlement';

async function settlePendingCheckout(
  ctx: OutboxConsumerCtx,
  provider: SubscriptionBilling,
  checkout: PendingCheckout
): Promise<readonly string[]> {
  const readAtMs = ctx.clock.now();
  const live: SubscriptionChange | null = await provider.readLiveSubscription(
    checkout.customerId
  );
  if (
    live === null ||
    live.provider !== provider.provider ||
    live.customerId !== checkout.customerId
  ) {
    const nowMs = ctx.clock.now();
    if (nowMs < checkout.startedAtMs + CHECKOUT_OPEN_MS)
      await recordPendingCheckout(ctx.tx, checkout, { stage: 'final', nowMs });
    return [];
  }
  return reconciledAccounts(
    await reconcileMembershipChange({
      transact: transactWithin(ctx.tx),
      clock: ctx.clock,
      createId: ctx.createId,
      provider,
      change: live,
      readAtMs,
      read: () => Promise.resolve(live),
      accountHint: checkout.accountId,
    })
  );
}

export function registerCheckoutSettlement(
  registry: OutboxConsumerRegistry,
  providers: SubscriptionProviders | null
): void {
  registry.register({
    id: CHECKOUT_SETTLEMENT_CONSUMER,
    delivery: 'background',
    on: checkoutSettlementDue,
    handler: async (ctx, checkout) => {
      const provider = providers?.byId.get(checkout.provider);
      if (provider === undefined) return;
      const accountIds = await settlePendingCheckout(ctx, provider, checkout);
      return { notifyUserIds: accountIds };
    },
  });
}
