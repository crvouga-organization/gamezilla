import sql, { type Sql } from '@platform/sql-shared/sql';

function spaceHost(): Sql<unknown> {
  return sql`COALESCE(s.host_member_id, s.host_account_id, s.host_id)`;
}

function hostedSpacesCte(
  userId: string,
  joins: Sql<unknown>,
  shown: Sql<unknown>
): Sql<unknown> {
  return sql`hosted_spaces AS (
    SELECT s.id, s.title, s.created_at
    FROM spaces_users AS su
    INNER JOIN spaces AS s ON s.id = su.space_id
    ${joins}
    WHERE su.user_id = ${userId}
      AND s.deleted_at IS NULL
      AND ${spaceHost()} = ${userId}
      ${shown}
    ORDER BY s.created_at DESC, s.id ASC, su.id ASC LIMIT 6
  )`;
}

function joinedSpacesCte(
  userId: string,
  joins: Sql<unknown>,
  shown: Sql<unknown>
): Sql<unknown> {
  return sql`joined_spaces AS (
    SELECT s.id, s.title, su.created_at
    FROM spaces_users AS su
    INNER JOIN spaces AS s ON s.id = su.space_id
    ${joins}
    WHERE su.user_id = ${userId}
      AND su.joined = ${true}
      AND su.deleted_at IS NULL
      AND s.deleted_at IS NULL
      AND ${spaceHost()} != ${userId}
      ${shown}
    ORDER BY su.created_at DESC, su.id ASC, s.id ASC LIMIT 6
  )`;
}

export function spaceActivityCtes(userId: string): Sql<unknown> {
  return sql`${hostedSpacesCte(userId, sql``, sql``)}, ${joinedSpacesCte(userId, sql``, sql``)}`;
}

export function viewerBlockJoins(
  viewerId: string,
  person: Sql<unknown>
): Sql<unknown> {
  return sql`LEFT JOIN friends_blocks AS by_viewer
      ON by_viewer.blocker_id = ${viewerId} AND by_viewer.blocked_id = ${person}
      AND by_viewer.deleted_at IS NULL
    LEFT JOIN friends_blocks AS by_person
      ON by_person.blocker_id = ${person} AND by_person.blocked_id = ${viewerId}
      AND by_person.deleted_at IS NULL`;
}

function viewerSeatJoins(
  viewerId: string,
  pair: readonly [string, string]
): Sql<unknown> {
  return sql`LEFT JOIN spaces_users AS mine
      ON mine.space_id = s.id AND mine.user_id = ${viewerId}
      AND mine.deleted_at IS NULL
    LEFT JOIN friends_friendships AS knows_person
      ON knows_person.user_low = ${pair[0]} AND knows_person.user_high = ${pair[1]}
      AND knows_person.deleted_at IS NULL`;
}

function viewerHostJoins(viewerId: string): Sql<unknown> {
  return sql`LEFT JOIN friends_friendships AS host_above
      ON host_above.user_low = ${viewerId} AND host_above.user_high = ${spaceHost()}
      AND host_above.deleted_at IS NULL
    LEFT JOIN friends_friendships AS host_below
      ON host_below.user_low = ${spaceHost()} AND host_below.user_high = ${viewerId}
      AND host_below.deleted_at IS NULL`;
}

function openToViewer(): Sql<unknown> {
  return sql`mine.id, knows_person.id,
        CASE WHEN s.visibility = 'public'
          AND COALESCE(s.discoverable, ${true}) = ${true} THEN s.id END`;
}

export function spaceActivityForViewerCtes(
  viewerId: string,
  userId: string,
  pair: readonly [string, string]
): Sql<unknown> {
  return sql`${hostedSpacesCte(
    userId,
    viewerSeatJoins(viewerId, pair),
    sql`AND COALESCE(${openToViewer()}) IS NOT NULL`
  )}, ${joinedSpacesCte(
    userId,
    sql`${viewerSeatJoins(viewerId, pair)}
    ${viewerHostJoins(viewerId)}
    ${viewerBlockJoins(viewerId, spaceHost())}`,
    sql`AND by_viewer.id IS NULL AND by_person.id IS NULL
      AND COALESCE(${openToViewer()}, host_above.id, host_below.id,
        CASE WHEN ${spaceHost()} = ${viewerId} THEN s.id END) IS NOT NULL`
  )}`;
}
