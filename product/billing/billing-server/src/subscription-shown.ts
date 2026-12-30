import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import {
  createServiceRecorder,
  type ServiceRecorder,
} from '@platform/observability-shared/experience-metrics';
import {
  defineOutboxConsumer,
  type OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { SubscriptionChange } from '@platform/payments-shared/subscription';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import {
  PREVIOUS_SUBSCRIPTION_KEY,
  SUBSCRIPTION_DELIVERY,
} from '@product/billing-shared/durable-billing-ids';

const SUBSCRIPTION_SHOWN_CONSUMER = SUBSCRIPTION_DELIVERY.shown;

const subscriptionShown = createMessageNamespace(
  'billing',
  PREVIOUS_SUBSCRIPTION_KEY
)(
  'shown',
  (value): value is { readonly lagMs: number | null } =>
    isPlainRecord(value) &&
    (value['lagMs'] === null || typeof value['lagMs'] === 'number')
);

export async function scheduleSubscriptionShown(
  tx: SqlTx,
  change: SubscriptionChange,
  nowMs: number
): Promise<void> {
  const id = [
    SUBSCRIPTION_SHOWN_CONSUMER,
    change.provider,
    change.subscriptionId,
    nowMs,
    change.offerPriceKey,
    change.subscription.status,
    change.subscription.periodEndMs,
    change.subscription.endsAtPeriodEnd,
  ].join(':');
  const lagMs =
    change.changedAtMs === undefined
      ? null
      : Math.max(0, nowMs - change.changedAtMs);
  await new Outbox({
    tx,
    env: { now: () => new Date(nowMs), createId: () => id },
  }).send({
    id,
    message: subscriptionShown({ lagMs }),
    availableAt: new Date(nowMs),
  });
}

export function registerSubscriptionShown(
  registry: OutboxConsumerRegistry,
  service: () => ServiceRecorder = createServiceRecorder
): void {
  registry.register(
    defineOutboxConsumer({
      id: SUBSCRIPTION_SHOWN_CONSUMER,
      delivery: 'background',
      on: subscriptionShown,
      handler: async (_ctx, payload) => {
        service().record('subscription-reconciled', payload.lagMs);
      },
    })
  );
}
