import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import * as z from 'zod';
import { closePendingFriendRequest } from './friends-actor';

export const declineFriendRequestMutation = defineMutation({
  name: 'declineFriendRequest',
  args: z.object({ requestId: z.string().min(1) }),
  run: (ctx, { requestId }) =>
    closePendingFriendRequest(ctx, {
      requestId,
      key: PERMISSION.friendsAnswerRequest,
      refusal: 'Cannot decline this request.',
      status: 'declined',
    }),
});
