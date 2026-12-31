import { explained } from '@platform/ui-semantic-client/semantic-content';
import type { FriendActionMutations } from '@product/friends-shared/friend-action-types';
import type { Accessor } from 'solid-js';
import { useFriendRequestErrorText } from './friend-request-error-label';
import { useAcceptFriendRequest } from './use-accept-friend-request';
import { useCancelFriendRequest } from './use-cancel-friend-request';
import { useDeclineFriendRequest } from './use-decline-friend-request';
import { useUnblockUser } from './use-friendship-change';
import {
  SendFriendRequestError,
  useSendFriendRequest,
} from './use-send-friend-request';

export function useFriendActionMutations(input: {
  readonly userId: Accessor<string>;
  readonly incomingRequestId: Accessor<string | null>;
  readonly outgoingRequestId: Accessor<string | null>;
}): FriendActionMutations {
  const refusalText = useFriendRequestErrorText();
  const sendFriendRequest = useSendFriendRequest();
  const acceptFriendRequest = useAcceptFriendRequest();
  const declineFriendRequest = useDeclineFriendRequest();
  const cancelFriendRequest = useCancelFriendRequest();
  const unblockUser = useUnblockUser();

  const addFriend = async () => {
    try {
      await sendFriendRequest(input.userId());
    } catch (error) {
      if (!(error instanceof SendFriendRequestError)) throw error;
      throw explained(refusalText(error.code));
    }
  };
  const confirmRequest = async () => {
    const requestId = input.incomingRequestId();
    if (requestId === null) return;
    await acceptFriendRequest(requestId);
  };
  const deleteRequest = async () => {
    const requestId = input.incomingRequestId();
    if (requestId === null) return;
    await declineFriendRequest(requestId);
  };
  const cancelRequest = async () => {
    const requestId = input.outgoingRequestId();
    if (requestId === null) return;
    await cancelFriendRequest(requestId, input.userId());
  };
  const unblock = async () => {
    await unblockUser(input.userId());
  };

  return { addFriend, confirmRequest, deleteRequest, cancelRequest, unblock };
}
