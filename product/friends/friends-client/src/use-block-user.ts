import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useCreateId } from '@platform/uuid-client/solid';
import {
  blockUserMutation,
  type ReportReason,
} from '@product/friends-shared/block-user-mutation';

export function useBlockUser() {
  const mutationClient = useMutationClient();
  const createId = useCreateId();
  return async (userId: string, report?: ReportReason) => {
    const result = await mutationClient.mutate(blockUserMutation, {
      blockId: createId(),
      userId,
      ...(report ? { report } : {}),
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
