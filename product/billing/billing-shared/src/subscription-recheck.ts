import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { Outbox } from '@platform/outbox-shared/outbox';
import type {
  Subscription,
  SubscriptionChange,
} from '@platform/payments-shared/subscription';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { PREVIOUS_SUBSCRIPTION_KEY } from './durable-billing-ids';

const HOUR_MS = 60 * 60 * 1000;

export const SUBSCRIPTION_RECHECK_AFTER_PERIOD_END_MS = 24 * HOUR_MS;

export const SUBSCRIPTION_RECHECK_MIN_INTERVAL_MS = 24 * HOUR_MS;

export const subscriptionRecheckDue = createMessageNamespace(
  'billing',
  PREVIOUS_SUBSCRIPTION_KEY
)(
  'recheck-due',
  (
    value
  ): value is {
    readonly provider: string;
    readonly subscriptionId: string;
  } =>
    isPlainRecord(value) &&
    typeof value['provider'] === 'string' &&
    typeof value['subscriptionId'] === 'string'
);

export function subscriptionRecheckAtMs(
  subscription: Pick<Subscription, 'status' | 'periodEndMs'>,
  nowMs: number
): number | null {
  if (subscription.status === 'ended') return null;
  const afterPeriod =
    (subscription.periodEndMs ?? nowMs) +
    SUBSCRIPTION_RECHECK_AFTER_PERIOD_END_MS;
  return Math.max(afterPeriod, nowMs + SUBSCRIPTION_RECHECK_MIN_INTERVAL_MS);
}

export type SubscriptionRecheckTarget = {
  readonly provider: string;
  readonly subscriptionId: string;
};

export async function scheduleSubscriptionRecheck(
  tx: SqlTx,
  change: SubscriptionChange,
  nowMs: number
): Promise<void> {
  const atMs = subscriptionRecheckAtMs(change.subscription, nowMs);
  if (atMs === null) return;
  await scheduleSubscriptionRecheckAt(tx, change, { atMs, nowMs });
}

export async function scheduleSubscriptionRecheckAt(
  tx: SqlTx,
  target: SubscriptionRecheckTarget,
  at: { readonly atMs: number; readonly nowMs: number }
): Promise<void> {
  const id = `billing-recheck:${target.provider}:${target.subscriptionId}:${String(at.atMs)}`;
  await new Outbox({
    tx,
    env: { now: () => new Date(at.nowMs), createId: () => id },
  }).send({
    id,
    message: subscriptionRecheckDue({
      provider: target.provider,
      subscriptionId: target.subscriptionId,
    }),
    availableAt: new Date(at.atMs),
  });
}
