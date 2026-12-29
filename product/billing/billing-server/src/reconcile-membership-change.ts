import type { Clock } from '@platform/clock-shared/types';
import type {
  SubscriptionBilling,
  SubscriptionChange,
} from '@platform/payments-shared/subscription';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { isGuestUser } from '@product/auth-shared/anon-user-service';
import type { BillingNotify } from '@product/billing-shared/billing-route-deps';
import { CustomerLinks } from '@product/billing-shared/customer-links';
import { applyCurrentMembership } from './apply-membership-change';
import {
  CUSTOMER_TABLES,
  customerChange,
  MEMBERSHIP_TABLES,
  NO_CHANGE,
  type Transact,
} from './billing-changes';
import { settleClosedCustomer } from './settle-deleted-payments';

export type MembershipReconciliation =
  | { readonly kind: 'settled' }
  | { readonly kind: 'unowned' }
  | {
      readonly kind: 'projected';
      readonly accountId: string;
      readonly linked: boolean;
      readonly applied: boolean;
    };

export type ReconcileMembershipChangeArgs = {
  readonly transact: Transact;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly provider: SubscriptionBilling;
  readonly change: SubscriptionChange;
  readonly readAtMs: number;
  readonly read: () => Promise<SubscriptionChange | null>;
  readonly accountHint: string | null;
};

async function linkHintedAccount(
  tx: SqlTx,
  args: ReconcileMembershipChangeArgs & { readonly accountId: string }
): Promise<boolean> {
  if ((await isGuestUser(tx, args.accountId)) === null) return false;
  const outcome = await new CustomerLinks(tx).link({
    accountId: args.accountId,
    provider: args.provider.provider,
    customerId: args.change.customerId,
    now: () => args.clock.now(),
    createId: args.createId,
  });
  return outcome.kind === 'linked';
}

async function ownerOf(
  args: ReconcileMembershipChangeArgs
): Promise<{ readonly accountId: string; readonly linked: boolean } | null> {
  const known = await args.transact((tx) =>
    new CustomerLinks(tx).accountOf(
      args.provider.provider,
      args.change.customerId
    )
  );
  if (known !== null) return { accountId: known, linked: false };
  const hint = args.accountHint;
  if (hint === null) return null;
  const linked = await args.transact(
    (tx) => linkHintedAccount(tx, { ...args, accountId: hint }),
    (isLinked) => (isLinked ? customerChange(hint) : NO_CHANGE)
  );
  return linked ? { accountId: hint, linked: true } : null;
}

export async function reconcileMembershipChange(
  args: ReconcileMembershipChangeArgs
): Promise<MembershipReconciliation> {
  const { provider, change } = args;
  if (change.provider !== provider.provider) {
    throw new Error(
      `billing: ${provider.provider} reported a ${change.provider} change`
    );
  }
  const settle = () =>
    args.transact((tx) =>
      settleClosedCustomer(tx, {
        provider,
        customerId: change.customerId,
        nowMs: args.clock.now(),
      })
    );
  if (await settle()) return { kind: 'settled' };
  const owner = await ownerOf(args);
  if (owner === null) return { kind: 'unowned' };
  const applied = await applyCurrentMembership({
    transact: args.transact,
    clock: args.clock,
    accountId: owner.accountId,
    change,
    readAtMs: args.readAtMs,
    read: args.read,
  });
  if (!applied && (await settle())) return { kind: 'settled' };
  return { kind: 'projected', ...owner, applied };
}

export function reconciledAccounts(
  reconciliation: MembershipReconciliation
): readonly string[] {
  return reconciliation.kind === 'projected' &&
    (reconciliation.applied || reconciliation.linked)
    ? [reconciliation.accountId]
    : [];
}

export async function notifyReconciled(
  notifyUser: BillingNotify,
  reconciliation: MembershipReconciliation
): Promise<void> {
  if (reconciliation.kind !== 'projected') return;
  if (reconciliation.linked)
    await notifyUser(
      reconciliation.accountId,
      'billing:customer',
      CUSTOMER_TABLES
    );
  if (reconciliation.applied)
    await notifyUser(
      reconciliation.accountId,
      'billing:membership',
      MEMBERSHIP_TABLES
    );
}
