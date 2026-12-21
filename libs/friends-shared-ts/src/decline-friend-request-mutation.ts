import { readMutationPermissionSnapshot } from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import {
  requireFriendsUseInSnapshot,
  requireRequestPartInSnapshot,
} from './friends-actor';
import { FRIENDS_NOT_FOUND } from './friends-mutation-codes';
import { FriendRequestClosed } from './friends-outbox-messages';

type FriendRequestRow = {
  readonly id: string;
  readonly from_user_id: string;
  readonly to_user_id: string;
  readonly status: string;
  readonly responded_at: string | null;
};

async function findRequest(
  tx: MutationDb,
  requestId: string
): Promise<FriendRequestRow | undefined> {
  const rows = await tx.query(sql<FriendRequestRow>`
    SELECT id, from_user_id, to_user_id, status, responded_at
    FROM friends_requests WHERE id = ${requestId} LIMIT 1
  `);
  return rows[0];
}

export const declineFriendRequestMutation = defineMutation({
  name: 'declineFriendRequest',
  args: z.object({ requestId: z.string().min(1) }),
  async run({ tx, env }, { requestId }) {
    const [permissions, request] = await Promise.all([
      readMutationPermissionSnapshot({ tx, env }),
      findRequest(tx, requestId),
    ]);
    requireFriendsUseInSnapshot(permissions, env);
    if (request === undefined) {
      throw new MutationError(FRIENDS_NOT_FOUND, 'Friend request not found.');
    }
    requireRequestPartInSnapshot(permissions, {
      key: PERMISSION.friendsAnswerRequest,
      request,
      refusal: 'Cannot decline this request.',
    });
    if (request.status === 'pending') {
      const now = env.now().toISOString();
      await tx.run(sql`
        UPDATE friends_requests
        SET status = 'declined', updated_at = ${now}, responded_at = ${now}
        WHERE id = ${requestId}
      `);
      if (env.serverNow !== undefined) {
        await new Outbox({ tx, env }).send({
          id: `friends.outbox/request-closed:${requestId}`,
          message: FriendRequestClosed({
            requestId,
            toUserId: request.to_user_id,
          }),
        });
      }
    }
  },
});
