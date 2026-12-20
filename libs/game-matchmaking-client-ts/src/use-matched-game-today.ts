import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { useMatchedGameAllowance } from '@libs/permissions-client-ts/use-can';
import { begunGamesSql } from '@libs/permissions-shared-ts/matched-game-allowance';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';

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
