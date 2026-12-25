import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { unblockUserMutation } from '@product/friends-shared/unblock-user-mutation';

export function useUnblockUser() {
  const mutationClient = useMutationClient();
  return async (userId: string) => {
    const result = await mutationClient.mutate(unblockUserMutation, {
      userId,
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
