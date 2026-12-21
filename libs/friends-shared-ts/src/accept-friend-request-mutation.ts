import { readMutationPermissionSnapshot } from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';

import { canonicalUserPair } from './canonical-pair';
import {
  requireFriendsUseInSnapshot,
  requireRequestPartInSnapshot,
} from './friends-actor';
import {
  FRIENDS_BLOCKED,
  FRIENDS_FORBIDDEN,
  FRIENDS_NOT_FOUND,
} from './friends-mutation-codes';
import { FriendRequestAccepted } from './friends-outbox-messages';
import { pairId } from './pair-id';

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

async function blockedForRequest(
  tx: MutationDb,
  actor: string,
  requestId: string
): Promise<boolean> {
  const rows = await tx.query(sql<{ readonly id: string }>`
    SELECT fb.id FROM friends_blocks AS fb
    JOIN friends_requests AS fr ON fr.id = ${requestId}
    WHERE fb.deleted_at IS NULL
      AND (
        (fb.blocker_id = ${actor} AND fb.blocked_id = fr.from_user_id)
        OR (fb.blocker_id = fr.from_user_id AND fb.blocked_id = ${actor})
      )
    ORDER BY fb.id ASC
    LIMIT 1
  `);
  return rows.length > 0;
}

async function pendingRequestIdsForPair(
  tx: MutationDb,
  actor: string,
  requestId: string
): Promise<readonly string[]> {
  const rows = await tx.query(sql<{ readonly id: string }>`
    SELECT other.id FROM friends_requests AS other
    JOIN friends_requests AS target ON target.id = ${requestId}
    WHERE other.status = 'pending'
      AND (
        (other.from_user_id = ${actor} AND other.to_user_id = target.from_user_id)
        OR (other.from_user_id = target.from_user_id AND other.to_user_id = ${actor})
      )
  `);
  return rows.map((row) => row.id);
}

async function recordFriendship(
  tx: MutationDb,
  pair: {
    readonly actor: string;
    readonly request: FriendRequestRow;
    readonly pendingIds: readonly string[];
    readonly now: string;
  }
): Promise<void> {
  const { actor, request, pendingIds, now } = pair;
  const requestId = request.id;
  const idsToAccept =
    pendingIds.length > 0 ? [...new Set(pendingIds)] : [requestId];
  const { userLow, userHigh } = canonicalUserPair(actor, request.from_user_id);
  await Promise.all([
    ...idsToAccept.map((id) =>
      tx.run(sql`
        UPDATE friends_requests
        SET status = 'accepted', updated_at = ${now}, responded_at = ${now}
        WHERE id = ${id} AND status = 'pending'
      `)
    ),
    tx.run(sql`
      INSERT INTO friends_friendships (
        id, user_low, user_high, created_at, source_request_id, deleted_at
      )
      VALUES (
        ${pairId(userLow, userHigh)}, ${userLow}, ${userHigh}, ${now},
        ${requestId}, ${null}
      )
      ON CONFLICT (user_low, user_high) DO UPDATE SET
        deleted_at = NULL,
        created_at = excluded.created_at,
        source_request_id = excluded.source_request_id
    `),
  ]);
}

export const acceptFriendRequestMutation = defineMutation({
  name: 'acceptFriendRequest',
  pendingUx: 'pending',
  args: z.object({ requestId: z.string().min(1) }),
  async run({ tx, env }, { requestId }) {
    const [permissions, request, blocked, pendingIds] = await Promise.all([
      readMutationPermissionSnapshot({ tx, env }),
      findRequest(tx, requestId),
      blockedForRequest(tx, env.actorId, requestId),
      pendingRequestIdsForPair(tx, env.actorId, requestId),
    ]);
    const actor = requireFriendsUseInSnapshot(permissions, env);
    if (request === undefined) {
      throw new MutationError(FRIENDS_NOT_FOUND, 'Friend request not found.');
    }
    if (request.status === 'account_deleted')
      throw new MutationError(
        'account_deleted',
        'This request is no longer available because the account was deleted.'
      );
    requireRequestPartInSnapshot(permissions, {
      key: PERMISSION.friendsAnswerRequest,
      request,
      refusal: 'Cannot accept this request.',
    });
    if (request.status === 'accepted') return;
    if (request.status !== 'pending') {
      throw new MutationError(
        FRIENDS_FORBIDDEN,
        'Friend request is not pending.'
      );
    }
    if (blocked) {
      throw new MutationError(
        FRIENDS_BLOCKED,
        'You cannot accept this request.'
      );
    }
    const now = env.now().toISOString();
    await recordFriendship(tx, { actor, request, pendingIds, now });
    if (env.serverNow !== undefined) {
      await new Outbox({ tx, env }).send({
        id: `friends.outbox/request-accepted:${requestId}`,
        message: FriendRequestAccepted({
          requestId,
          fromUserId: request.from_user_id,
          toUserId: request.to_user_id,
        }),
      });
    }
  },
});
