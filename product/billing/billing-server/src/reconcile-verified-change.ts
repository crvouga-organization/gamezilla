import type { Logger } from '@platform/logger-shared/logger';
import type {
  CallbackResult,
  SubscriptionBilling,
  SubscriptionChange,
} from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { BillingRouteDeps } from '@product/billing-shared/billing-route-deps';
import { CustomerLinks } from '@product/billing-shared/customer-links';
import { schedulePaymentAccessCheck } from '@product/billing-shared/payment-access';
import { recordPaymentEvidence } from '@product/billing-shared/payment-evidence';
import { transactWith } from './billing-changes';
import {
  notifyReconciled,
  reconcileSubscriptionChange,
} from './reconcile-subscription-change';
import { countWebhookTimeliness } from './reconciliation-metrics';
import { settleClosedCustomer } from './settle-deleted-payments';
import { webhookTimeliness } from './webhook-timeliness';

export type VerifiedReconciliation =
  | 'settled'
  | 'unlinked'
  | 'payments'
  | 'subscription';

function settleIfClosed(
  sql: SqlClient,
  deps: BillingRouteDeps,
  provider: SubscriptionBilling,
  customerId: string
): Promise<boolean> {
  return sql.transaction((tx) =>
    settleClosedCustomer(tx, {
      provider,
      customerId,
      nowMs: deps.clock.now(),
    })
  );
}

async function reconcilePayments(
  deps: BillingRouteDeps,
  sql: SqlClient,
  hint: {
    readonly provider: SubscriptionBilling;
    readonly change: Extract<CallbackResult, { kind: 'payments' }>;
  },
  accountId: string
): Promise<VerifiedReconciliation> {
  const { provider, change } = hint;
  const payments = await provider.readPayments(change.customerId);
  if (await settleIfClosed(sql, deps, provider, change.customerId))
    return 'settled';
  await sql.transaction(async (tx) => {
    const nowMs = deps.clock.now();
    await recordPaymentEvidence(tx, accountId, provider.provider, {
      payments,
      nowMs,
    });
    await schedulePaymentAccessCheck(tx, {
      provider: provider.provider,
      customerId: change.customerId,
      accountId,
      paidAtMs: change.paidAtMs,
      nowMs,
    });
  });
  return 'payments';
}

export type VerifiedChange = {
  readonly provider: SubscriptionBilling;
  readonly change: Extract<
    CallbackResult,
    { kind: 'subscription' | 'payments' }
  >;
  readonly readAtMs: number;
  readonly readSubscription: () => Promise<SubscriptionChange | null>;
};

async function reconcileSubscriptionCallback(
  deps: BillingRouteDeps,
  log: Logger,
  verified: VerifiedChange & {
    readonly change: Extract<CallbackResult, { kind: 'subscription' }>;
  }
): Promise<VerifiedReconciliation> {
  const { provider, change, readAtMs, readSubscription } = verified;
  const sql = deps.getSqlClient();
  const timeliness = await webhookTimeliness(sql, change);
  const reconciliation = await reconcileSubscriptionChange({
    transact: transactWith(sql, () => deps.clock.now()),
    clock: deps.clock,
    createId: deps.createId,
    provider,
    change,
    readAtMs,
    read: readSubscription,
    accountHint: null,
  });
  if (reconciliation.kind === 'settled') return 'settled';
  if (reconciliation.kind === 'unowned') {
    log.warn('billing callback: no account is linked to the customer', {
      provider: provider.provider,
      kind: change.kind,
    });
    return 'unlinked';
  }
  countWebhookTimeliness(timeliness);
  await notifyReconciled(deps.notifyUser, reconciliation);
  return 'subscription';
}

export async function reconcileVerifiedChange(
  deps: BillingRouteDeps,
  log: Logger,
  verified: VerifiedChange
): Promise<VerifiedReconciliation> {
  const { provider, change } = verified;
  if (change.kind === 'subscription')
    return await reconcileSubscriptionCallback(deps, log, {
      ...verified,
      change,
    });
  const sql = deps.getSqlClient();
  const accountId = await new CustomerLinks(sql).accountOf(
    change.provider,
    change.customerId
  );
  if (await settleIfClosed(sql, deps, provider, change.customerId))
    return 'settled';
  if (accountId === null) {
    log.warn('billing callback: no account is linked to the customer', {
      provider: provider.provider,
      kind: change.kind,
    });
    return 'unlinked';
  }
  return await reconcilePayments(deps, sql, { provider, change }, accountId);
}
