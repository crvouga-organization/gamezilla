import type { FriendActionPillsProps } from '@product/friends-shared/friend-action-types';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';
import type { JSX } from '@solidjs/web';
import { FriendActionPillsForStatus } from './friend-action-pills-by-status';
import { useFriendActionMutations } from './use-friend-action-mutations';

/**
 * The friend action pills for one person, wired to the friend mutations: a
 * list row's compact trailing control.
 */
export function FriendActionPills(props: FriendActionPillsProps): JSX.Element {
  const moderation = useModeration();
  const mutations = useFriendActionMutations({
    userId: () => props.userId,
    incomingRequestId: () => props.incomingRequestId,
    outgoingRequestId: () => props.outgoingRequestId,
  });
  return (
    <FriendActionPillsForStatus
      status={props.status}
      mutations={mutations}
      onChanged={props.onChanged}
      compact
      username={props.username}
      displayName={usernameLabel(moderation(), props.username, props.userId)}
    />
  );
}
