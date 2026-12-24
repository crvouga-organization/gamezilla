import { removeSpaceUserMutation } from '@product/spaces-shared/remove-space-user-mutation';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';

export function useRemoveSpaceUser() {
  const mutationClient = useMutationClient();
  return async (spaceId: string, userId: string) => {
    const result = await mutationClient.mutate(removeSpaceUserMutation, {
      spaceId,
      userId,
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
