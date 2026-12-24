import { useMyId } from '@product/auth-client/use-current-user';
import { useMatchedGameAllowance } from '@product/permissions-client/use-can';
import { begunGamesSql } from '@product/permissions-shared/matched-game-allowance';
import { createQuery } from '@platform/sync-engine-client/create-query';

export function useMatchedGameToday() {
  const myId = useMyId();
  const begun = createQuery(() => begunGamesSql(myId()));
  const allowance = useMatchedGameAllowance(() =>
    begun.rows().map((row) => row.created_at)
  );
  const isLoading = () => begun.isLoading() || allowance.isLoading();
  return {
    decision: allowance.decision,
    left: () => (isLoading() ? null : allowance.left()),
    isLoading,
  };
}
