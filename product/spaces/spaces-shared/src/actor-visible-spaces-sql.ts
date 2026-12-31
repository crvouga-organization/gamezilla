import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import type { QueryHeldCtx } from '@platform/sync-engine-shared/queries-types';

export function friendIdsForMemberSql(
  memberId: string
): Sql<{ readonly friend_id: string }> {
  return sql<{ readonly friend_id: string }>`
    SELECT f.user_high AS friend_id
    FROM friends_friendships AS f
    WHERE f.user_low = ${memberId} AND f.deleted_at IS NULL
    UNION
    SELECT f.user_low AS friend_id
    FROM friends_friendships AS f
    WHERE f.user_high = ${memberId} AND f.deleted_at IS NULL
  `;
}

export function friendIdsForMemberIncludingTombstonesSql(
  memberId: string
): Sql<{ readonly friend_id: string }> {
  return sql<{ readonly friend_id: string }>`
    SELECT f.user_high AS friend_id
    FROM friends_friendships AS f
    WHERE ${memberId} = f.user_low
    UNION
    SELECT f.user_low AS friend_id
    FROM friends_friendships AS f
    WHERE ${memberId} = f.user_high
  `;
}

function actorVisibleSpaceIdsSql(
  actorId: string
): Sql<{ readonly id: string }> {
  return sql<{ readonly id: string }>`
    WITH friends AS (
      ${friendIdsForMemberIncludingTombstonesSql(actorId)}
    )
    SELECT id FROM spaces WHERE host_member_id = ${actorId}
    UNION
    SELECT id FROM spaces WHERE host_account_id = ${actorId}
    UNION
    SELECT space_id AS id FROM spaces_users WHERE user_id = ${actorId}
    UNION
    SELECT s.id FROM spaces AS s INNER JOIN friends AS fa ON s.host_account_id = fa.friend_id
    UNION
    SELECT s.id FROM spaces AS s INNER JOIN friends AS fm ON s.host_member_id = fm.friend_id
    UNION
    SELECT su.space_id AS id FROM spaces_users AS su INNER JOIN friends AS fu ON su.user_id = fu.friend_id
  `;
}

export function actorVisibleSpacesPredicateSql(
  actorId: string
): Sql<Record<string, unknown>> {
  return sql<Record<string, unknown>>`
    s.id IN (${actorVisibleSpaceIdsSql(actorId)})
  `;
}

export function ownLiveSpaceIdsSql(
  actorId: string
): Sql<{ readonly id: string }> {
  return sql<{ readonly id: string }>`
    SELECT s.id, s.updated_at AS changed_at FROM spaces AS s
    WHERE s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL AND s.host_member_id = ${actorId}
    UNION
    SELECT s.id, s.updated_at AS changed_at FROM spaces AS s
    WHERE s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL AND s.host_account_id = ${actorId}
    UNION
    SELECT s.id, s.updated_at AS changed_at FROM spaces AS s
    INNER JOIN spaces_users AS su ON su.space_id = s.id
    WHERE s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL AND su.user_id = ${actorId} AND su.deleted_at IS NULL
    ORDER BY changed_at DESC
  `;
}

export async function isOwnSpaceHere(
  { db, env }: QueryHeldCtx,
  { spaceId }: { readonly spaceId: string }
): Promise<boolean> {
  const rows = await db.query(
    sql`SELECT host_member_id FROM spaces WHERE id = ${spaceId} LIMIT 1`
  );
  return rows[0]?.['host_member_id'] === env.actorId;
}
