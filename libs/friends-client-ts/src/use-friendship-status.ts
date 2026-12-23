import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { canonicalUserPair } from '@libs/friends-shared-ts/canonical-pair';
import type { FriendshipStatus } from '@libs/friends-shared-ts/friends-types';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { type Accessor, createMemo } from 'solid-js';

type StatusRow = {
  readonly status: FriendshipStatus;
  readonly incoming_request_id: string | null;
  readonly outgoing_request_id: string | null;
};

export type FriendshipRelation = {
  readonly status: Accessor<FriendshipStatus | null>;
  readonly incomingRequestId: Accessor<string | null>;
  readonly outgoingRequestId: Accessor<string | null>;
};

function noneStatusSql(): Sql<StatusRow> {
  return sql<StatusRow>`
    SELECT
      'none' AS status,
      CAST(NULL AS TEXT) AS incoming_request_id,
      CAST(NULL AS TEXT) AS outgoing_request_id
  `;
}

function pendingRequestIdSql(fromUserId: string, toUserId: string) {
  return sql`
    SELECT id FROM friends_requests
    WHERE from_user_id = ${fromUserId} AND to_user_id = ${toUserId}
      AND status = 'pending' AND deleted_at IS NULL
    ORDER BY created_at ASC, id ASC LIMIT 1
  `;
}

function friendshipStatusSql(
  myId: string,
  targetUserId: string
): Sql<StatusRow> {
  if (myId.length === 0 || targetUserId.length === 0 || myId === targetUserId) {
    return noneStatusSql();
  }
  const { userLow, userHigh } = canonicalUserPair(myId, targetUserId);
  return sql<StatusRow>`
    SELECT
      CASE
        WHEN EXISTS (
          SELECT blocker_id FROM friends_blocks
          WHERE blocker_id = ${myId} AND blocked_id = ${targetUserId} AND deleted_at IS NULL
        ) THEN 'blocked_by_me'
        WHEN EXISTS (
          SELECT user_low FROM friends_friendships
          WHERE user_low = ${userLow} AND user_high = ${userHigh} AND deleted_at IS NULL
        ) THEN 'friends'
        WHEN EXISTS (${pendingRequestIdSql(myId, targetUserId)}) THEN 'pending_outgoing'
        WHEN EXISTS (${pendingRequestIdSql(targetUserId, myId)}) THEN 'pending_incoming'
        ELSE 'none'
      END AS status,
      (${pendingRequestIdSql(targetUserId, myId)}) AS incoming_request_id,
      (${pendingRequestIdSql(myId, targetUserId)}) AS outgoing_request_id
  `;
}

export function useFriendshipRelation(
  targetUserId: Accessor<string>
): FriendshipRelation {
  const { paintReady } = useSyncEngine();
  const myId = useMyId();
  const enabled = createMemo(() => {
    const target = targetUserId();
    return (
      paintReady() &&
      myId().length > 0 &&
      target.length > 0 &&
      myId() !== target
    );
  });
  const { rows, isLoading } = createQuery(() =>
    enabled() ? friendshipStatusSql(myId(), targetUserId()) : noneStatusSql()
  );
  const row = createMemo(() =>
    enabled() && !isLoading() ? (rows()[0] ?? null) : null
  );
  const status = createMemo((): FriendshipStatus | null => {
    if (!paintReady()) return null;
    if (!enabled()) return 'none';
    if (isLoading()) return null;
    return row()?.status ?? 'none';
  });
  const incomingRequestId = createMemo(
    () => row()?.incoming_request_id ?? null
  );
  const outgoingRequestId = createMemo(
    () => row()?.outgoing_request_id ?? null
  );
  return { status, incomingRequestId, outgoingRequestId };
}
