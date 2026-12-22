import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';

function spaceHost(): Sql<unknown> {
  return sql`COALESCE(s.host_member_id, s.host_account_id, s.host_id)`;
}

export function spaceActivityCtes(userId: string): Sql<unknown> {
  return sql`hosted_spaces AS (
    SELECT s.id, s.title, s.created_at
    FROM spaces_users AS su
    INNER JOIN spaces AS s ON s.id = su.space_id
    WHERE su.user_id = ${userId}
      AND s.deleted_at IS NULL
      AND ${spaceHost()} = ${userId}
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
    ORDER BY su.created_at DESC, su.id ASC, s.id ASC LIMIT 6
  )`;
}
