import { sendFriendRequestMutation } from '@product/friends-shared/send-friend-request-mutation';
import { assert } from '@platform/assert-shared/singleton';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useCreateId } from '@platform/uuid-client/solid';

export class SendFriendRequestError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    assert.nonEmptyString(
      code,
      'SendFriendRequestError code must be non-empty'
    );
    assert.nonEmptyString(
      message,
      'SendFriendRequestError message must be non-empty'
    );
    super(message);
    this.name = 'SendFriendRequestError';
    this.code = code;
  }
}

export function useSendFriendRequest() {
  const mutationClient = useMutationClient();
  const createId = useCreateId();
  return async (toUserId: string) => {
    const result = await mutationClient.mutate(sendFriendRequestMutation, {
      requestId: createId(),
      toUserId,
    });
    if (result.ok) return;
    const failure = result.failures[0];
    throw new SendFriendRequestError(
      failure?.code ?? 'UNKNOWN',
      failure?.message ?? "Couldn't send"
    );
  };
}
