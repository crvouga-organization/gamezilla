import { acceptFriendRequestMutation } from './accept-friend-request-mutation';
import { blockUserMutation } from './block-user-mutation';
import { cancelFriendRequestMutation } from './cancel-friend-request-mutation';
import { declineFriendRequestMutation } from './decline-friend-request-mutation';
import { removeFriendMutation } from './remove-friend-mutation';
import { reviewReport } from './report-review';
import { sendFriendRequestMutation } from './send-friend-request-mutation';
import { unblockUserMutation } from './unblock-user-mutation';

export const FRIENDS_MUTATIONS = [
  sendFriendRequestMutation,
  acceptFriendRequestMutation,
  declineFriendRequestMutation,
  cancelFriendRequestMutation,
  removeFriendMutation,
  blockUserMutation,
  unblockUserMutation,
  reviewReport,
] as const;
