import { useLingui } from '@platform/lingui-solid-client/macro';
import type { Decision } from '@platform/policy-shared/decision';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { confirmAccountDeletionMutation } from '@product/account-privacy-shared/confirm-account-deletion-mutation';
import { useMyId } from '@product/auth-client/use-current-user';
import { useSignOut } from '@product/auth-client/use-sign-out';
import { usePermissions } from '@product/permissions-client/use-permissions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createMemo, createSignal } from 'solid-js';
import { privacyDenial } from './privacy-denial';

function useDeviceReceipt() {
  const { rows, isLoading: receiptsLoading } = createQuery(
    () =>
      sql<{
        owner_id: string;
        erase_by: string;
        cancellation_status: string | null;
      }>`SELECT owner_id, erase_by, cancellation_status FROM profile_deletion_receipts ORDER BY confirmed_at DESC, id ASC LIMIT 1`
  );
  const receipt = createMemo(() => {
    const latest = rows()[0];
    if (!latest) return null;
    return {
      eraseBy: latest.erase_by,
      cancellationComplete: latest.cancellation_status === 'complete',
    };
  });
  return { receipt, receiptsLoading, receiptOwner: () => rows()[0]?.owner_id };
}

export function useAccountDeletion() {
  const { t } = useLingui();
  const permissions = usePermissions();
  const myId = useMyId();
  const client = useMutationClient();
  const signOut = useSignOut();
  const { receipt, receiptsLoading, receiptOwner } = useDeviceReceipt();
  const [reviewedOwner, setReviewedOwner] = createSignal<string | null>(null);
  const [confirmedOwner, setConfirmedOwner] = createSignal<string | null>(null);
  // A device can retain a receipt from a different account. Only the owner
  // under review can complete this flow, including after automatic sign-out.
  const reviewReceipt = () => {
    const owner = receiptOwner();
    return owner === myId() || owner === confirmedOwner() ? receipt() : null;
  };
  const confirming = () => {
    const owner = reviewedOwner();
    return owner !== null && (owner === myId() || owner === confirmedOwner());
  };
  const cancel = () => setReviewedOwner(null);
  const [denial, setDenial] = createSignal<Decision | null>(null);
  const allowed = () => {
    const decision = permissions.can(PERMISSION.profileDeleteAccount);
    setDenial(decision.allowed ? null : decision);
    return decision.allowed;
  };
  const refuse = (decision: Decision): never => {
    setDenial(decision);
    cancel();
    throw explained(
      t`Account deletion was not confirmed. Nothing was deleted.`
    );
  };
  return {
    isLoading: () => receiptsLoading() || permissions.isLoading(),
    receiptsLoading,
    receipt,
    reviewReceipt,
    confirming,
    denial,
    review: () => {
      if (receiptsLoading() || permissions.isLoading() || reviewReceipt())
        return;
      if (allowed()) setReviewedOwner(myId());
    },
    cancel,
    confirm: async () => {
      const decision = permissions.can(PERMISSION.profileDeleteAccount);
      if (!decision.allowed) refuse(decision);
      const owner = reviewedOwner();
      if (!owner || owner !== myId() || reviewReceipt()) {
        cancel();
        throw explained(
          t`Account deletion was not confirmed. Nothing was deleted.`
        );
      }
      setDenial(null);
      const result = await client.mutate(confirmAccountDeletionMutation, {
        confirmed: true,
      });
      if (!result.ok) {
        const failure = result.failures[0];
        const refused = privacyDenial(failure, PERMISSION.profileDeleteAccount);
        if (refused !== null) refuse(refused);
        throw explained(
          failure?.code === 'account_deleted'
            ? t`This account was already deleted. Sign in again to start a new account.`
            : t`Account deletion did not go through. Nothing was deleted. Try again.`
        );
      }
      setConfirmedOwner(owner);
      await signOut();
    },
  };
}
