import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import * as z from 'zod';
import { closePendingFriendRequest } from './friends-actor';

export const cancelFriendRequestMutation = defineMutation({
  name: 'cancelFriendRequest',
  args: z.object({
    requestId: z.string().min(1),
    toUserId: z.string().min(1).optional(),
  }),
  run: (ctx, { requestId, toUserId }) =>
    closePendingFriendRequest(ctx, {
      requestId,
      ...(toUserId !== undefined ? { toUserId } : {}),
      key: PERMISSION.friendsCancelRequest,
      refusal: 'Cannot cancel this request.',
      status: 'cancelled',
    }),
});
