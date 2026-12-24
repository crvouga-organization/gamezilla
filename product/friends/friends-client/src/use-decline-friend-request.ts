import { declineFriendRequestMutation } from '@product/friends-shared/decline-friend-request-mutation';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';

export function useDeclineFriendRequest() {
  const mutationClient = useMutationClient();
  return async (requestId: string) => {
    const result = await mutationClient.mutate(declineFriendRequestMutation, {
      requestId,
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
