import { confirmAccountDeletionMutation } from '@product/account-privacy-shared/confirm-account-deletion-mutation';
import { useSignOut } from '@product/auth-client/use-sign-out';
import { usePermissions } from '@product/permissions-client/use-permissions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { Decision } from '@platform/permissions-shared/decision';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { createMemo, createSignal } from 'solid-js';
import { privacyDenial } from './privacy-denial';

export function useAccountDeletion() {
  const { t } = useLingui();
  const permissions = usePermissions();
  const client = useMutationClient();
  const signOut = useSignOut();
  const { rows, isLoading: receiptsLoading } = createQuery(
    () =>
      sql<{
        erase_by: string;
        cancellation_status: string | null;
      }>`SELECT erase_by, cancellation_status FROM profile_deletion_receipts ORDER BY confirmed_at DESC, id ASC LIMIT 1`
  );
  const receipt = createMemo(() => rows()[0]?.erase_by ?? null);
  const [confirming, setConfirming] = createSignal(false);
  const [denial, setDenial] = createSignal<Decision | null>(null);
  const allowed = () => {
    const decision = permissions.can(PERMISSION.profileDeleteAccount);
    setDenial(decision.allowed ? null : decision);
    return decision.allowed;
  };
  const refuse = (decision: Decision): never => {
    setDenial(decision);
    setConfirming(false);
    throw explained(
      t`Account deletion was not confirmed. Nothing was deleted.`
    );
  };
  return {
    isLoading: () => receiptsLoading() || permissions.isLoading(),
    cancellationStatus: () => rows()[0]?.cancellation_status ?? 'pending',
    receipt,
    confirming,
    denial,
    review: () => {
      if (permissions.isLoading()) return;
      if (allowed()) setConfirming(true);
    },
    cancel: () => setConfirming(false),
    confirm: async () => {
      const decision = permissions.can(PERMISSION.profileDeleteAccount);
      if (!decision.allowed) refuse(decision);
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
      await signOut();
    },
  };
}
