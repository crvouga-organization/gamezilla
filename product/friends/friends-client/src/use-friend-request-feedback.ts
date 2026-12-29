import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMutationFeedback } from '@platform/sync-engine-client/use-mutation-feedback';
import type { MutationFeedbackScope } from '@platform/sync-engine-snapshots-client/mutation-status';
import { sendFriendRequestMutation } from '@product/friends-shared/send-friend-request-mutation';
import { type Accessor, createMemo } from 'solid-js';
import type { FriendRequestOutcome } from './friend-request-feedback-view';

export function useFriendRequestFeedback(input: {
  readonly userId: Accessor<string>;
  readonly outgoingRequestId: Accessor<string | null>;
}): Accessor<FriendRequestOutcome | null> {
  const engine = useSyncEngine();
  const feedback = useMutationFeedback(
    sendFriendRequestMutation.name,
    (): MutationFeedbackScope => {
      const requestId = input.outgoingRequestId();
      return requestId === null ? { toUserId: input.userId() } : { requestId };
    }
  );
  return createMemo((): FriendRequestOutcome | null => {
    const current = feedback();
    if (current?.status === 'rejected') {
      return { status: 'rejected', code: current.code ?? '' };
    }
    if (input.outgoingRequestId() === null) return null;
    if (current?.status === 'confirmed') return { status: 'confirmed' };
    if (current?.status === 'pending') {
      return { status: 'pending', online: engine.status().online };
    }
    return null;
  });
}
