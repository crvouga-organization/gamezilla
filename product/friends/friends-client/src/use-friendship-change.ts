import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { removeFriendMutation } from '@product/friends-shared/remove-friend-mutation';
import { unblockUserMutation } from '@product/friends-shared/unblock-user-mutation';

function useFriendshipChange(
  mutation: typeof removeFriendMutation | typeof unblockUserMutation
) {
  const client = useMutationClient();
  return async (userId: string) => {
    const result = await client.mutate(mutation, { userId });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}

export function useRemoveFriend() {
  return useFriendshipChange(removeFriendMutation);
}

export function useUnblockUser() {
  return useFriendshipChange(unblockUserMutation);
}
