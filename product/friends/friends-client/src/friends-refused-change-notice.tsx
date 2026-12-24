import { RefusedChangeNotice } from '@product/app-env-client/refused-change-notice';
import { blockUserMutation } from '@product/friends-shared/block-user-mutation';
import { cancelFriendRequestMutation } from '@product/friends-shared/cancel-friend-request-mutation';
import { declineFriendRequestMutation } from '@product/friends-shared/decline-friend-request-mutation';
import { removeFriendMutation } from '@product/friends-shared/remove-friend-mutation';
import { unblockUserMutation } from '@product/friends-shared/unblock-user-mutation';
import type { JSX } from '@solidjs/web';

const FRIEND_CHANGES: readonly string[] = [
  blockUserMutation.name,
  unblockUserMutation.name,
  removeFriendMutation.name,
  cancelFriendRequestMutation.name,
  declineFriendRequestMutation.name,
];

/** A refused friend change, inline on the friends list or a profile. */
export function FriendsRefusedChangeNotice(): JSX.Element {
  return <RefusedChangeNotice mutations={FRIEND_CHANGES} />;
}
