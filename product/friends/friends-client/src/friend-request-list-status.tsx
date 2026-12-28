import { useMutationFeedback } from '@platform/sync-engine-client/use-mutation-feedback';
import { sendFriendRequestMutation } from '@product/friends-shared/send-friend-request-mutation';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FriendRequestDeliveryTag } from './friend-action-status-renderers';

export function FriendRequestListStatus(props: {
  readonly requestId: string | null | undefined;
}): JSX.Element {
  return (
    <Show when={props.requestId} keyed fallback={<FriendRequestDeliveryTag />}>
      {(requestId) => {
        const feedback = useMutationFeedback(
          sendFriendRequestMutation.name,
          () => ({ requestId })
        );
        return <FriendRequestDeliveryTag delivery={feedback()?.status} />;
      }}
    </Show>
  );
}
