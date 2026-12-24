import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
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
