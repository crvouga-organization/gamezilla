import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { leaveSpaceMutation } from '@product/spaces-shared/leave-space-mutation';

export function useLeaveSpace() {
  const mutationClient = useMutationClient();
  return async (spaceId: string) => {
    const result = await mutationClient.mutate(leaveSpaceMutation, { spaceId });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
