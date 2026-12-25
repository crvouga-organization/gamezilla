import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { cancelFriendRequestMutation } from '@product/friends-shared/cancel-friend-request-mutation';

export function useCancelFriendRequest() {
  const mutationClient = useMutationClient();
  return async (requestId: string, toUserId?: string) => {
    const result = await mutationClient.mutate(cancelFriendRequestMutation, {
      requestId,
      ...(toUserId !== undefined && toUserId.length > 0 ? { toUserId } : {}),
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
}
