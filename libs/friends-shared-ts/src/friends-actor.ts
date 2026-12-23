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

function findCloseCandidates(
  tx: MutationDb,
  args: {
    readonly actorId: string;
    readonly requestId: string;
    readonly toUserId?: string;
    readonly status: 'cancelled' | 'declined';
  }
): Promise<FriendRequestRow[]> {
  if (args.status === 'cancelled' && args.toUserId !== undefined) {
    return tx.query(sql<FriendRequestRow>`
      SELECT id, from_user_id, to_user_id, status, responded_at
      FROM friends_requests
      WHERE id = ${args.requestId}
        OR (
          from_user_id = ${args.actorId}
          AND to_user_id = ${args.toUserId}
          AND status = 'pending'
          AND deleted_at IS NULL
        )
      ORDER BY created_at ASC, id ASC
    `);
  }
  return tx.query(sql<FriendRequestRow>`
    SELECT other.id, other.from_user_id, other.to_user_id, other.status, other.responded_at
    FROM friends_requests AS other
    JOIN friends_requests AS target ON target.id = ${args.requestId}
    WHERE other.id = ${args.requestId}
      OR (
        other.from_user_id = target.from_user_id
        AND other.to_user_id = target.to_user_id
        AND other.status = 'pending'
        AND other.deleted_at IS NULL
      )
    ORDER BY other.created_at ASC, other.id ASC
  `);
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

async function applyClosedRequests(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: {
    readonly pendingIds: readonly string[];
    readonly toUserId: string;
    readonly status: 'cancelled' | 'declined';
  }
): Promise<void> {
  const { tx, env } = ctx;
  const now = env.now().toISOString();
  await Promise.all(
    args.pendingIds.map((id) =>
      tx.run(sql`
        UPDATE friends_requests
        SET status = ${args.status}, updated_at = ${now}, responded_at = ${now}
        WHERE id = ${id}
      `)
    )
  );
  if (env.serverNow === undefined) return;
  await Promise.all(
    args.pendingIds.map((id) =>
      new Outbox(ctx).send({
        id: `friends.outbox/request-closed:${id}`,
        message: FriendRequestClosed({
          requestId: id,
          toUserId: args.toUserId,
        }),
      })
    )
  );
}

export async function closePendingFriendRequest(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  args: {
    readonly requestId: string;
    readonly toUserId?: string;
    readonly key:
      | typeof PERMISSION.friendsCancelRequest
      | typeof PERMISSION.friendsAnswerRequest;
    readonly refusal: string;
    readonly status: 'cancelled' | 'declined';
  }
): Promise<void> {
  const { tx, env } = ctx;
  const [permissions, candidates] = await Promise.all([
    readMutationPermissionSnapshot(ctx),
    findCloseCandidates(tx, {
      actorId: env.actorId,
      requestId: args.requestId,
      ...(args.toUserId !== undefined ? { toUserId: args.toUserId } : {}),
      status: args.status,
    }),
  ]);
  requireFriendsUseInSnapshot(permissions, env);
  const request =
    candidates.find((row) => row.id === args.requestId) ?? candidates[0];
  if (request === undefined) {
    throw new MutationError(FRIENDS_NOT_FOUND, 'Friend request not found.');
  }
  requireRequestPartInSnapshot(permissions, {
    key: args.key,
    request,
    refusal: args.refusal,
  });
  const pendingIds = [
    ...new Set(
      candidates
        .filter(
          (row) =>
            row.from_user_id === request.from_user_id &&
            row.to_user_id === request.to_user_id &&
            row.status === 'pending'
        )
        .map((row) => row.id)
    ),
  ];
  if (pendingIds.length === 0) return;
  await applyClosedRequests(ctx, {
    pendingIds,
    toUserId: request.to_user_id,
    status: args.status,
  });
}
