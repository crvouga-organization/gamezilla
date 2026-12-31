import sql from '@platform/sql-shared/sql';

export function friendshipRows(actor: string) {
  return sql`
      WITH friendship_rows AS (
        SELECT id, user_low, user_high, created_at, source_request_id, deleted_at
        FROM friends_friendships
        WHERE user_low = ${actor}
        UNION
        SELECT id, user_low, user_high, created_at, source_request_id, deleted_at
        FROM friends_friendships
        WHERE user_high = ${actor}
      ), peer_ids AS (
        SELECT user_high AS id
        FROM friendship_rows
        WHERE user_low = ${actor} AND user_high <> '' AND user_high <> ${actor}
        UNION
        SELECT user_low AS id
        FROM friendship_rows
        WHERE user_high = ${actor} AND user_low <> '' AND user_low <> ${actor}
      ), peer_profiles AS (
        SELECT p.id, p.created_at, p.username, p.username_norm, p.avatar_config,
          p.username_changed_at, p.account_kind, p.deleted_at
        FROM profile AS p
        INNER JOIN peer_ids AS pid ON pid.id = p.id
      ), payload_ids AS (
        SELECT 'friendship' AS row_kind, id
        FROM friendship_rows
        UNION ALL
        SELECT 'profile', id
        FROM peer_profiles
      )
      SELECT payload.row_kind, payload.id,
        COALESCE(f.created_at, p.created_at) AS created_at,
        COALESCE(f.deleted_at, p.deleted_at) AS deleted_at,
        f.user_low, f.user_high, f.source_request_id,
        p.username, p.username_norm, p.avatar_config, p.username_changed_at, p.account_kind
      FROM payload_ids AS payload
      LEFT JOIN friendship_rows AS f ON payload.row_kind = 'friendship' AND f.id = payload.id
      LEFT JOIN peer_profiles AS p ON payload.row_kind = 'profile' AND p.id = payload.id
      ORDER BY payload.id
    `;
}
