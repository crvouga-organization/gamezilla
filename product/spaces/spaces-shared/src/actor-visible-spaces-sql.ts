import type { Sql } from '@platform/sql-shared/sql';
import sql, { join } from '@platform/sql-shared/sql';
import type { Bookmark } from '@platform/sync-engine-shared/bookmark';
import type { QueryHeldCtx } from '@platform/sync-engine-shared/queries-types';

export function friendIdsForMemberSql(
  memberId: string
): Sql<{ readonly friend_id: string }> {
  return sql<{ readonly friend_id: string }>`
    SELECT user_high AS friend_id FROM friends_friendships
    WHERE user_low = ${memberId} AND deleted_at IS NULL
    UNION
    SELECT user_low AS friend_id FROM friends_friendships
    WHERE user_high = ${memberId} AND deleted_at IS NULL
  `;
}

export function personAndFriendsSql(
  memberId: string
): Sql<{ readonly id: string }> {
  return sql<{ readonly id: string }>`
    SELECT CAST(${memberId} AS TEXT) AS id
    UNION
    ${friendIdsForMemberSql(memberId)}
  `;
}

export const cameIntoSpaceSql = (): Sql<Record<string, unknown>> =>
  sql<
    Record<string, unknown>
  >`CASE WHEN su.joined = ${true} THEN 1 ELSE su.participation_revision END > 0`;

const hasBeenThereSql = (actorId: string): Sql<unknown> =>
  sql`CASE WHEN su.user_id = ${actorId} THEN 1 WHEN su.joined = ${true} THEN 1 ELSE su.participation_revision END > 0`;

export const isToldEverything = (bookmark: Bookmark | undefined): boolean =>
  bookmark === undefined || bookmark.changedBehind;

export function onlyLiveSql(bookmark: Bookmark | undefined): Sql<unknown> {
  return isToldEverything(bookmark)
    ? sql``
    : sql`AND s.stopped_at IS NULL AND s.ended_at IS NULL`;
}

export const believedLive = (
  bookmark: Bookmark | undefined
): readonly string[] =>
  isToldEverything(bookmark) ? [] : (bookmark?.open ?? []);

function visibleBelievedLiveSql(actorId: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`
    UNION
    SELECT s.id FROM spaces AS s
    INNER JOIN people ON people.id IN (s.host_member_id, s.host_account_id)
    WHERE s.id IN (${join([...ids])})
    UNION
    SELECT su.space_id AS id FROM spaces_users AS su
    WHERE su.space_id IN (${join([...ids])}) AND su.user_id IN (SELECT id FROM people)
      AND ${hasBeenThereSql(actorId)}`;
}

export function actorVisibleSpaceIdsSql(
  actorId: string,
  bookmark?: Bookmark
): Sql<{ readonly id: string }> {
  return sql<{ readonly id: string }>`
    WITH people AS (${personAndFriendsSql(actorId)})
    SELECT s.id FROM spaces AS s
    WHERE s.host_member_id IN (SELECT id FROM people) ${onlyLiveSql(bookmark)}
    UNION
    SELECT s.id FROM spaces AS s
    WHERE s.host_account_id IN (SELECT id FROM people) ${onlyLiveSql(bookmark)}
    UNION
    SELECT s.id FROM spaces_users AS su INNER JOIN spaces AS s ON s.id = su.space_id
    WHERE su.user_id IN (SELECT id FROM people)
      AND ${hasBeenThereSql(actorId)} ${onlyLiveSql(bookmark)}
    ${visibleBelievedLiveSql(actorId, believedLive(bookmark))}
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
  actorId: string | Sql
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
