import {
  decideInMutationSnapshot,
  type MutationPermissionSnapshot,
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type {
  MutationDb,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { FRIENDS_FORBIDDEN, FRIENDS_NOT_FOUND } from './friends-mutation-codes';
import { FriendRequestClosed } from './friends-outbox-messages';

export type FriendRequestRow = {
  readonly id: string;
  readonly from_user_id: string;
  readonly to_user_id: string;
  readonly status: string;
  readonly responded_at: string | null;
};

export async function findFriendRequest(
  tx: MutationDb,
  requestId: string
): Promise<FriendRequestRow | undefined> {
  const rows = await tx.query(sql<FriendRequestRow>`
    SELECT id, from_user_id, to_user_id, status, responded_at
    FROM friends_requests WHERE id = ${requestId} LIMIT 1
  `);
  return rows[0];
}

export function requireFriendsUseInSnapshot(
  permissions: MutationPermissionSnapshot,
  env: Pick<MutationEnv, 'actorId'>
): string {
  requireInMutationSnapshot(permissions, PERMISSION.friendsUse);
  return env.actorId;
}

type RequestPartArgs = {
  readonly key:
    | typeof PERMISSION.friendsCancelRequest
    | typeof PERMISSION.friendsAnswerRequest;
  readonly request: {
    readonly from_user_id: string;
    readonly to_user_id: string;
  };
  readonly refusal: string;
};

export function requireRequestPartInSnapshot(
  permissions: MutationPermissionSnapshot,
  args: RequestPartArgs
): void {
  const decision = decideInMutationSnapshot(permissions, args.key, {
    friendRequest: {
      fromUserId: args.request.from_user_id,
      toUserId: args.request.to_user_id,
    },
  });
  if (!decision.allowed) {
    throw new MutationError(FRIENDS_FORBIDDEN, args.refusal);
  }
}

export async function closePendingFriendRequest(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: {
    readonly requestId: string;
    readonly key:
      | typeof PERMISSION.friendsCancelRequest
      | typeof PERMISSION.friendsAnswerRequest;
    readonly refusal: string;
    readonly status: 'cancelled' | 'declined';
  }
): Promise<void> {
  const { tx, env } = ctx;
  const [permissions, request] = await Promise.all([
    readMutationPermissionSnapshot(ctx),
    findFriendRequest(tx, args.requestId),
  ]);
  requireFriendsUseInSnapshot(permissions, env);
  if (request === undefined) {
    throw new MutationError(FRIENDS_NOT_FOUND, 'Friend request not found.');
  }
  requireRequestPartInSnapshot(permissions, {
    key: args.key,
    request,
    refusal: args.refusal,
  });
  if (request.status !== 'pending') return;
  const now = env.now().toISOString();
  await tx.run(sql`
    UPDATE friends_requests
    SET status = ${args.status}, updated_at = ${now}, responded_at = ${now}
    WHERE id = ${args.requestId}
  `);
  if (env.serverNow !== undefined) {
    await new Outbox(ctx).send({
      id: `friends.outbox/request-closed:${args.requestId}`,
      message: FriendRequestClosed({
        requestId: args.requestId,
        toUserId: request.to_user_id,
      }),
    });
  }
}
