import { removeFriendMutation } from '@product/friends-shared/remove-friend-mutation';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';

export function useRemoveFriend() {
  const mutationClient = useMutationClient();
  return async (userId: string) => {
    const result = await mutationClient.mutate(removeFriendMutation, {
      userId,
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
