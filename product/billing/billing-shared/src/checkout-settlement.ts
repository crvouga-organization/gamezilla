import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { PREVIOUS_SUBSCRIPTION_KEY } from './durable-billing-ids';

const HOUR_MS = 60 * 60 * 1000;

export const CHECKOUT_SETTLEMENT_GRACE_MS = HOUR_MS;

export const CHECKOUT_OPEN_MS = 25 * HOUR_MS;

export type PendingCheckout = {
  readonly provider: string;
  readonly accountId: string;
  readonly customerId: string;
  readonly startedAtMs: number;
  readonly operationId?: string | undefined;
};

function identifier(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.trim() === value
  );
}

function validStart(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    Number.isFinite(new Date(value + CHECKOUT_OPEN_MS).getTime())
  );
}

export const checkoutSettlementDue = createMessageNamespace(
  'billing',
  PREVIOUS_SUBSCRIPTION_KEY
)(
  'checkout-settlement-due',
  (value): value is PendingCheckout =>
    isPlainRecord(value) &&
    identifier(value['provider']) &&
    identifier(value['accountId']) &&
    identifier(value['customerId']) &&
    validStart(value['startedAtMs']) &&
    (value['operationId'] === undefined || identifier(value['operationId']))
);

export function pendingCheckoutId(
  checkout: Pick<
    PendingCheckout,
    'provider' | 'customerId' | 'startedAtMs' | 'operationId'
  >,
  stage: 'grace' | 'final'
): string {
  if (checkout.operationId !== undefined)
    return `billing-checkout:${checkout.provider}:${checkout.customerId}:${checkout.operationId}:${stage}`;
  const window = Math.floor(
    checkout.startedAtMs / CHECKOUT_SETTLEMENT_GRACE_MS
  );
  return `billing-checkout:${checkout.provider}:${checkout.customerId}:${String(window)}:${stage}`;
}

export async function recordPendingCheckout(
  tx: SqlTx,
  checkout: PendingCheckout,
  at: { readonly stage: 'grace' | 'final'; readonly nowMs: number }
): Promise<void> {
  const { stage } = at;
  const id = pendingCheckoutId(checkout, stage);
  const dueAtMs =
    checkout.startedAtMs +
    (stage === 'grace' ? CHECKOUT_SETTLEMENT_GRACE_MS : CHECKOUT_OPEN_MS);
  await new Outbox({
    tx,
    env: { now: () => new Date(at.nowMs), createId: () => id },
  }).send({
    id,
    message: checkoutSettlementDue(checkout),
    availableAt: new Date(dueAtMs),
  });
}
