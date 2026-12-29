import sql, { type Sql } from '@platform/sql-shared/sql';

function spaceHost(): Sql<unknown> {
  return sql`COALESCE(s.host_member_id, s.host_account_id, s.host_id)`;
}

function spaceCtes(userId: string, shown: Sql<unknown>): Sql<unknown> {
  return sql`hosted_spaces AS (
    SELECT s.id, s.title, s.created_at
    FROM spaces_users AS su
    INNER JOIN spaces AS s ON s.id = su.space_id
    WHERE su.user_id = ${userId}
      AND s.deleted_at IS NULL
      AND ${spaceHost()} = ${userId}
      ${shown}
    ORDER BY s.created_at DESC, s.id ASC, su.id ASC LIMIT 6
  ), joined_spaces AS (
    SELECT s.id, s.title, su.created_at
    FROM spaces_users AS su
    INNER JOIN spaces AS s ON s.id = su.space_id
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
  return spaceCtes(userId, sql``);
}

export function outsideViewerBlocks(people: Sql<unknown>): Sql<unknown> {
  return sql`NOT EXISTS (
        SELECT 1 FROM viewer_blocks AS hidden WHERE hidden.person_id IN (${people})
      )`;
}

function shownToViewer(userId: string, viewerId: string): Sql<unknown> {
  return sql`AND ${outsideViewerBlocks(sql`s.host_member_id, s.host_account_id`)}
      AND (
        (s.visibility = 'public' AND COALESCE(s.discoverable, ${true}) = ${true})
        OR ${viewerId} IN (s.host_member_id, s.host_account_id)
        OR EXISTS (
          SELECT 1 FROM viewer_friends AS known
          WHERE known.person_id IN (${userId}, s.host_member_id, s.host_account_id)
        )
        OR EXISTS (
          SELECT 1 FROM spaces_users AS mine
          WHERE mine.space_id = s.id AND mine.user_id = ${viewerId}
            AND mine.deleted_at IS NULL
        )
      )`;
}

export function spaceActivityForViewerCtes(
  userId: string,
  viewerId: string
): Sql<unknown> {
  return sql`viewer_friends AS (
    SELECT user_high AS person_id
    FROM friends_friendships
    WHERE user_low = ${viewerId} AND deleted_at IS NULL
    UNION
    SELECT user_low AS person_id
    FROM friends_friendships
    WHERE user_high = ${viewerId} AND deleted_at IS NULL
  ), viewer_blocks AS (
    SELECT blocked_id AS person_id
    FROM friends_blocks
    WHERE blocker_id = ${viewerId} AND deleted_at IS NULL
    UNION
    SELECT blocker_id AS person_id
    FROM friends_blocks
    WHERE blocked_id = ${viewerId} AND deleted_at IS NULL
  ), ${spaceCtes(userId, shownToViewer(userId, viewerId))}`;
}
