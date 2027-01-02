import { deferredModule } from '@platform/async-client/deferred-component';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';

const LEAVE_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/leave-space-mutation')
);

export function useLeaveSpace() {
  const mutationClient = useMutationClient();
  return async (spaceId: string) => {
    const { leaveSpaceMutation } = await LEAVE_SPACE_MUTATION.load();
    const result = await mutationClient.mutate(leaveSpaceMutation, { spaceId });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
