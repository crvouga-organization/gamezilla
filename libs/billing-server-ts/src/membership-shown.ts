import type { MembershipChange } from '@pkgs/billing-root-shared-ts/membership';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import {
  createServiceRecorder,
  type ServiceRecorder,
} from '@pkgs/observability-root-shared-ts/experience-metrics';
import {
  defineOutboxConsumer,
  type OutboxConsumerRegistry,
} from '@pkgs/outbox-shared-ts/define-consumer';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';

const MEMBERSHIP_SHOWN_CONSUMER = 'billing-membership-shown';

const membershipShown = createMessageNamespace('billing', 'membership')(
  'shown',
  (value): value is { readonly lagMs: number | null } =>
    isPlainRecord(value) &&
    (value['lagMs'] === null || typeof value['lagMs'] === 'number')
);

export async function scheduleMembershipShown(
  tx: SqlTx,
  change: MembershipChange,
  nowMs: number
): Promise<void> {
  const id = [
    MEMBERSHIP_SHOWN_CONSUMER,
    change.provider,
    change.subscriptionId,
    nowMs,
    change.offerPriceKey,
    change.membership.status,
    change.membership.periodEndMs,
    change.membership.endsAtPeriodEnd,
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
    message: membershipShown({ lagMs }),
    availableAt: new Date(nowMs),
  });
}

export function registerMembershipShown(
  registry: OutboxConsumerRegistry,
  service: () => ServiceRecorder = createServiceRecorder
): void {
  registry.register(
    defineOutboxConsumer({
      id: MEMBERSHIP_SHOWN_CONSUMER,
      delivery: 'background',
      on: membershipShown,
      handler: (_ctx, payload) => {
        service().record('membership-reconciled', payload.lagMs);
        return Promise.resolve();
      },
    })
  );
}
