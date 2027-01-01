import { useLingui } from '@platform/lingui-solid-client/macro';
import type { Decision } from '@platform/policy-shared/decision';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useMutationFeedback } from '@platform/sync-engine-client/use-mutation-feedback';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { confirmAccountDeletionMutation } from '@product/account-privacy-shared/confirm-account-deletion-mutation';
import { useMyId } from '@product/auth-client/use-current-user';
import { useSignOut } from '@product/auth-client/use-sign-out';
import { usePermissions } from '@product/permissions-client/use-permissions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createMemo, createSignal } from 'solid-js';
import { privacyDenial, usePrivacyRefusal } from './privacy-denial';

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

function useSubmitDeletion(showReceipt: () => void) {
  const { t } = useLingui();
  const client = useMutationClient();
  const signOut = useSignOut();
  return async (policyVersion: string): Promise<Decision | null> => {
    const result = await client.mutate(confirmAccountDeletionMutation, {
      confirmed: true,
    });
    if (!result.ok) {
      const failure = result.failures[0];
      const refused = privacyDenial(
        failure,
        PERMISSION.profileDeleteAccount,
        policyVersion
      );
      if (refused !== null) return refused;
      throw explained(
        failure?.code === 'account_deleted'
          ? t`This account was already deleted. Sign in again to start a new account.`
          : t`Account deletion did not go through. Nothing was deleted. Try again.`
      );
    }
    try {
      showReceipt();
    } finally {
      await signOut();
    }
    return null;
  };
}

function useDeletionFeedback() {
  const { t } = useLingui();
  const feedback = useMutationFeedback(confirmAccountDeletionMutation.name);
  const pending = () => feedback()?.status === 'pending';
  const failure = () => {
    const answer = feedback();
    if (answer?.status !== 'rejected') return undefined;
    return answer.code === 'account_deleted'
      ? t`This account was already deleted. Sign in again to start a new account.`
      : t`Account deletion was refused. Nothing was deleted.`;
  };
  return { feedback, pending, failure };
}

export function useAccountDeletion(showReceipt: () => void) {
  const { t } = useLingui();
  const permissions = usePermissions();
  const myId = useMyId();
  const { receipt, receiptsLoading, receiptOwner } = useDeviceReceipt();
  const { feedback, pending, failure } = useDeletionFeedback();
  const isLoading = () =>
    receiptsLoading() || permissions.isLoading() || feedback() === undefined;
  const [reviewedOwner, setReviewedOwner] = createSignal<string | null>(null);
  const reviewReceipt = () => (receiptOwner() === myId() ? receipt() : null);
  const confirming = () =>
    reviewedOwner() !== null && reviewedOwner() === myId();
  const cancel = () => setReviewedOwner(null);
  const refusal = usePrivacyRefusal();
  const access = () =>
    refusal.denial() ?? permissions.can(PERMISSION.profileDeleteAccount);
  const stop = (): never => {
    cancel();
    throw explained(
      t`Account deletion was not confirmed. Nothing was deleted.`
    );
  };
  const submit = useSubmitDeletion(showReceipt);
  return {
    isLoading,
    feedback,
    pending,
    failure,
    receiptsLoading,
    receipt,
    receiptOwner,
    needsAccount: () =>
      permissions.can(PERMISSION.profileDeleteAccount).reason ===
      'requires_account',
    reviewReceipt,
    confirming,
    denial: refusal.denial,
    review: () => {
      if (isLoading() || pending() || reviewReceipt()) return;
      const decision = access();
      if (decision.allowed) setReviewedOwner(myId());
      else refusal.begin()(decision);
    },
    cancel,
    confirm: async () => {
      if (pending()) throw explained(t`Account deletion is not confirmed yet.`);
      const record = refusal.begin();
      const refuse = (decision: Decision): never => {
        record(decision);
        return stop();
      };
      const decision = access();
      if (!decision.allowed) refuse(decision);
      const owner = reviewedOwner();
      if (!owner || owner !== myId() || isLoading() || reviewReceipt()) stop();
      const refused = await submit(decision.policyVersion);
      if (refused !== null) refuse(refused);
    },
  };
}
