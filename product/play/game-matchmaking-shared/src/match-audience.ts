import sql from '@platform/sql-shared/sql';
import type { MultiplayerGame } from './game-state';

export const MATCH_WATCH_LIMIT = 8;

export function matchAudienceSql(spaceId: string, viewer: string) {
  return audience<MultiplayerGame>(spaceId, viewer, sql`g.*`);
}

export function matchAdmissionSql(spaceId: string, viewer: string) {
  return audience<{ id: string }>(spaceId, viewer, sql`g.id`);
}

function audience<T>(
  spaceId: string,
  viewer: string,
  fields: ReturnType<typeof sql>
) {
  return sql<T & { admitted: number }>`
    WITH target AS (
      SELECT g.id, g.white_id, g.black_id, g.red_id, g.blue_id, g.stakes FROM spaces s
      JOIN chess_multiplayer_players p ON p.owner_id = s.host_member_id
      JOIN chess_multiplayer_games g ON g.id = p.game_id
      WHERE s.id = ${spaceId} AND s.stopped_at IS NULL AND s.ended_at IS NULL
        AND s.deleted_at IS NULL AND p.deleted_at IS NULL AND g.deleted_at IS NULL
    ), seats AS (
      SELECT white_id AS person FROM target UNION SELECT black_id FROM target
      UNION SELECT red_id FROM target UNION SELECT blue_id FROM target
    ), guests AS (
      SELECT u.user_id, u.created_at, s.id AS space_id
      FROM target g
      JOIN chess_multiplayer_players p ON p.game_id = g.id AND p.deleted_at IS NULL
      JOIN spaces s ON s.host_member_id = p.owner_id AND p.owner_id IN (SELECT person FROM seats)
      JOIN spaces_users u ON u.space_id = s.id
      WHERE s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL
        AND u.deleted_at IS NULL AND u.joined = ${true}
        AND NOT EXISTS (SELECT 1 FROM seats WHERE person = u.user_id)
        AND (g.stakes = 'casual' OR EXISTS (
          SELECT 1 FROM friends_friendships f WHERE f.deleted_at IS NULL AND
            ((f.user_low = u.user_id AND f.user_high = s.host_member_id)
            OR (f.user_high = u.user_id AND f.user_low = s.host_member_id))))
        AND NOT EXISTS (
          SELECT 1 FROM friends_blocks b WHERE b.deleted_at IS NULL AND
            ((b.blocker_id = u.user_id AND b.blocked_id IN (SELECT person FROM seats))
            OR (b.blocked_id = u.user_id AND b.blocker_id IN (SELECT person FROM seats))))
        AND NOT EXISTS (
          SELECT 1 FROM profile_privacy_settings ps
          WHERE ps.owner_id IN (SELECT person FROM seats) AND ps.deleted_at IS NULL
            AND (COALESCE(ps.presence_visibility, 'everyone') NOT IN ('everyone','friends')
            OR ((ps.account_private = ${true} OR ps.presence_visibility = 'friends')
              AND NOT EXISTS (
                SELECT 1 FROM friends_friendships f WHERE f.deleted_at IS NULL AND
                  ((f.user_low = u.user_id AND f.user_high = ps.owner_id)
                  OR (f.user_high = u.user_id AND f.user_low = ps.owner_id))))))
    ), audience AS (
      SELECT user_id, ROW_NUMBER() OVER (ORDER BY MIN(created_at), user_id) AS place
      FROM guests GROUP BY user_id
    ), admitted_people AS (
      SELECT person FROM seats
      UNION SELECT j.user_id FROM guests j
      JOIN audience a ON a.user_id = j.user_id
      WHERE j.space_id = ${spaceId} AND a.place <= ${MATCH_WATCH_LIMIT}
    )
    SELECT ${fields}, CASE WHEN v.person IS NULL THEN 0 ELSE 1 END AS admitted
    FROM target t
    JOIN chess_multiplayer_games g ON g.id = t.id
    LEFT JOIN admitted_people v ON v.person = ${viewer}`;
}
