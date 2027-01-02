import sql, { type Sql } from '@platform/sql-shared/sql';
import type { MultiplayerGame } from './game-state';

const MATCH_WATCH_LIMIT = 8;

// Split by the empty field instead of one cross-column OR, so the
// indexability check sees only single-column predicates. match_history.id
// is a primary key, so the two joins match at most one row each and
// COALESCE picks the branch that matched.
const ARCHIVE_JOIN = sql`LEFT JOIN match_history AS mh_pgn ON mh_pgn.id = g.id AND g.outcome <> 'ongoing' AND g.pgn = ''
  LEFT JOIN match_history AS mh_fen ON mh_fen.id = g.id AND g.outcome <> 'ongoing' AND g.fen = ''`;
const ARCHIVE_COLS = sql`COALESCE(mh_pgn.meta, mh_fen.meta) AS mh_m, COALESCE(mh_pgn.ratings, mh_fen.ratings) AS mh_r, COALESCE(mh_pgn.payload, mh_fen.payload) AS mh_p, COALESCE(mh_pgn.white_id, mh_fen.white_id) AS mh_w, COALESCE(mh_pgn.black_id, mh_fen.black_id) AS mh_b`;

export type ArchivedJoinColumns = {
  readonly mh_m?: unknown;
  readonly mh_r?: unknown;
  readonly mh_p?: unknown;
  readonly mh_w?: unknown;
  readonly mh_b?: unknown;
};

export function matchAudienceSql(spaceId: string, viewer: string) {
  return audience<MultiplayerGame & ArchivedJoinColumns>(
    spaceId,
    viewer,
    sql`g.*, ${ARCHIVE_COLS}`,
    true
  );
}

export function matchAdmissionSql(spaceId: string, viewer: string) {
  return audience<{ id: string }>(spaceId, viewer, sql`g.id`);
}

function audience<T>(
  spaceId: string,
  viewer: string,
  fields: ReturnType<typeof sql>,
  withArchive = false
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
    ${withArchive ? ARCHIVE_JOIN : sql``}
    LEFT JOIN admitted_people v ON v.person = ${viewer}`;
}

export function matchSpaceSql(hostConditions: Sql<unknown>) {
  const hostJoin = sql`INNER JOIN spaces AS s ON ${hostConditions}`;
  return {
    players: sql`
SELECT p.* FROM chess_multiplayer_players AS p
${hostJoin}
ORDER BY p.id
`,
    games: sql`
SELECT g.*, ${ARCHIVE_COLS} FROM chess_multiplayer_games AS g
INNER JOIN chess_multiplayer_players AS p ON p.game_id = g.id
${ARCHIVE_JOIN}
${hostJoin}
ORDER BY g.id
`,
    searches: sql`
SELECT p.* FROM chess_opponent_searches AS p
${hostJoin}
ORDER BY p.id
`,
    profiles: sql`
WITH space_games AS (
  SELECT g.white_id, g.black_id, g.red_id, g.blue_id
  FROM chess_multiplayer_games AS g
  INNER JOIN chess_multiplayer_players AS p ON p.game_id = g.id
  ${hostJoin}
),
participant_ids AS (
  SELECT white_id AS id FROM space_games WHERE white_id IS NOT NULL AND white_id <> ''
  UNION
  SELECT black_id AS id FROM space_games WHERE black_id IS NOT NULL AND black_id <> ''
  UNION
  SELECT red_id AS id FROM space_games WHERE red_id IS NOT NULL AND red_id <> ''
  UNION
  SELECT blue_id AS id FROM space_games WHERE blue_id IS NOT NULL AND blue_id <> ''
)
SELECT p.id, p.created_at, p.updated_at,
  CASE WHEN p.deleted_at IS NULL THEN p.username ELSE '' END AS username,
  CASE WHEN p.deleted_at IS NULL THEN p.username_norm ELSE NULL END AS username_norm,
  CASE WHEN p.deleted_at IS NULL THEN p.avatar_config ELSE NULL END AS avatar_config,
  CASE WHEN p.deleted_at IS NULL THEN p.account_kind ELSE NULL END AS account_kind,
  p.username_changed_at, p.deleted_at
FROM profile AS p
INNER JOIN participant_ids AS pid ON pid.id = p.id
ORDER BY p.id
`,
  };
}
