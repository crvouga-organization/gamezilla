import sql, { ident, join, type Sql } from '@platform/sql-shared/sql';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import {
  PROFILE_ACTIVITY_LIMIT,
  PROFILE_BOARD_LIMIT,
} from '@product/game-matchmaking-shared/profile-match-queries';
import type { ClockSpeed } from '@product/game-matchmaking-shared/time-control';
import type { OfferedMatchControl } from './match-control-catalog';

export const KEPT_GAMES = 'game_finished_sessions';
export const FINISHED = sql`outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL`;

type ControlGroup = { readonly value: string; readonly ids: readonly string[] };

function sideWonSql(side: (typeof GAME_SIDES)[number]): Sql<unknown> {
  const token = `%,${side},%`;
  return sql`(outcome = ${side} OR (outcome = 'draw' AND (',' || COALESCE(winners, '') || ',') LIKE ${token}))`;
}

function isTrueDrawSql(): Sql<unknown> {
  return sql`(outcome = 'draw'
    AND (',' || COALESCE(winners, '') || ',') NOT LIKE '%,white,%'
    AND (',' || COALESCE(winners, '') || ',') NOT LIKE '%,black,%'
    AND (',' || COALESCE(winners, '') || ',') NOT LIKE '%,red,%'
    AND (',' || COALESCE(winners, '') || ',') NOT LIKE '%,blue,%')`;
}

function viewerSideSql(viewer: string): Sql<unknown> {
  return sql`CASE
    WHEN white_id = ${viewer} THEN 'white'
    WHEN black_id = ${viewer} THEN 'black'
    WHEN red_id = ${viewer} THEN 'red'
    WHEN blue_id = ${viewer} THEN 'blue'
    ELSE ''
  END`;
}

function viewerWonSql(viewer: string): Sql<unknown> {
  return sql`CASE
    WHEN white_id = ${viewer} THEN ${sideWonSql('white')}
    WHEN black_id = ${viewer} THEN ${sideWonSql('black')}
    WHEN red_id = ${viewer} THEN ${sideWonSql('red')}
    WHEN blue_id = ${viewer} THEN ${sideWonSql('blue')}
    ELSE FALSE
  END`;
}

function viewerIsStandInSql(viewer: string): Sql<unknown> {
  const side = viewerSideSql(viewer);
  return sql`((${side}) <> '' AND (',' || COALESCE(stand_ins, '') || ',') LIKE ('%,' || (${side}) || ',%'))`;
}

function viewerMatchResultSql(viewer: string): Sql<unknown> {
  return sql`CASE
    WHEN ${viewerIsStandInSql(viewer)} THEN 'lost'
    WHEN ${isTrueDrawSql()} THEN 'draw'
    WHEN ${viewerWonSql(viewer)} THEN 'won'
    ELSE 'lost'
  END`;
}

function viewerKeptResultSql(viewer: string): Sql<unknown> {
  return sql`CASE
    WHEN ${isTrueDrawSql()} THEN 'draw'
    WHEN ${viewerWonSql(viewer)} THEN 'won'
    ELSE 'lost'
  END`;
}

function groupControlsBy(
  controls: readonly OfferedMatchControl[],
  pick: (entry: OfferedMatchControl) => string | undefined
): readonly ControlGroup[] {
  const seen = new Set<string>();
  const grouped = new Map<string, string[]>();
  for (const entry of controls) {
    const value = pick(entry);
    if (value === undefined || seen.has(entry.control)) continue;
    seen.add(entry.control);
    let list = grouped.get(value);
    if (list === undefined) {
      list = [];
      grouped.set(value, list);
    }
    list.push(entry.control);
  }
  return [...grouped].map(([value, ids]) => ({ value, ids }));
}

function caseByControlsSql(groups: readonly ControlGroup[]): Sql<unknown> {
  if (groups.length === 0) return sql`''`;
  const branches = groups.map(
    (group) =>
      sql`WHEN time_control IN (${join(group.ids.map((id) => id))}) THEN ${group.value}`
  );
  return sql`CASE ${join(branches, ' ')} ELSE '' END`;
}

function gameKeySql(controls: readonly OfferedMatchControl[]): Sql<unknown> {
  return caseByControlsSql(groupControlsBy(controls, (entry) => entry.gameId));
}

function speedKeySql(controls: readonly OfferedMatchControl[]): Sql<unknown> {
  return caseByControlsSql(
    groupControlsBy(controls, (entry): ClockSpeed | undefined => entry.speed)
  );
}

function fallbackFenSql(
  controls: readonly OfferedMatchControl[]
): Sql<unknown> {
  if (controls.length === 0) return sql`COALESCE(fen, '')`;
  const ids = controls.map((entry) => entry.control);
  return sql`CASE WHEN time_control IN (${join(ids)}) THEN '' ELSE COALESCE(fen, '') END`;
}

function userFinishedGamesCte(viewer: string): Sql<unknown> {
  return sql`user_games AS (
    SELECT id, fen, time_control, outcome, winners, created_at, white_id, black_id, red_id, blue_id, stand_ins
    FROM chess_multiplayer_games WHERE white_id = ${viewer} AND ${FINISHED}
    UNION
    SELECT id, fen, time_control, outcome, winners, created_at, white_id, black_id, red_id, blue_id, stand_ins
    FROM chess_multiplayer_games WHERE black_id = ${viewer} AND ${FINISHED}
    UNION
    SELECT id, fen, time_control, outcome, winners, created_at, white_id, black_id, red_id, blue_id, stand_ins
    FROM chess_multiplayer_games WHERE red_id = ${viewer} AND ${FINISHED}
    UNION
    SELECT id, fen, time_control, outcome, winners, created_at, white_id, black_id, red_id, blue_id, stand_ins
    FROM chess_multiplayer_games WHERE blue_id = ${viewer} AND ${FINISHED}
  )`;
}

function classifiedCte(
  userId: string,
  controls: readonly OfferedMatchControl[]
): Sql<unknown> {
  return sql`classified AS (
    SELECT id, created_at, time_control, outcome, winners,
      white_id, black_id, red_id, blue_id, stand_ins,
      ${gameKeySql(controls)} AS game_key,
      ${speedKeySql(controls)} AS speed_key,
      ${fallbackFenSql(controls)} AS fallback_fen,
      ${viewerMatchResultSql(userId)} AS res
    FROM user_games
  )`;
}

export function hiddenPlayersSql(owner: string, viewer: string) {
  return sql`SELECT blocked_id AS person FROM friends_blocks WHERE blocker_id IN (${owner},${viewer}) AND deleted_at IS NULL
    UNION SELECT blocker_id AS person FROM friends_blocks WHERE blocked_id IN (${owner},${viewer}) AND deleted_at IS NULL`;
}

function visibleSeats(owner: string, viewer: string) {
  return sql`hidden AS (${hiddenPlayersSql(owner, viewer)}),
  seats AS (SELECT * FROM all_seats WHERE NOT EXISTS (SELECT 1 FROM hidden WHERE hidden.person = all_seats.person))`;
}

function seatsCte(): Sql<unknown> {
  return sql`all_seats AS (
    SELECT white_id AS person, CASE WHEN ${sideWonSql('white')} THEN 1 ELSE 0 END AS won, game_key, fallback_fen
    FROM classified WHERE white_id IS NOT NULL AND white_id <> '' AND white_id NOT LIKE 'deleted:%'
    UNION ALL
    SELECT black_id AS person, CASE WHEN ${sideWonSql('black')} THEN 1 ELSE 0 END AS won, game_key, fallback_fen
    FROM classified WHERE black_id IS NOT NULL AND black_id <> '' AND black_id NOT LIKE 'deleted:%'
    UNION ALL
    SELECT red_id AS person, CASE WHEN ${sideWonSql('red')} THEN 1 ELSE 0 END AS won, game_key, fallback_fen
    FROM classified WHERE red_id IS NOT NULL AND red_id <> '' AND red_id NOT LIKE 'deleted:%'
    UNION ALL
    SELECT blue_id AS person, CASE WHEN ${sideWonSql('blue')} THEN 1 ELSE 0 END AS won, game_key, fallback_fen
    FROM classified WHERE blue_id IS NOT NULL AND blue_id <> '' AND blue_id NOT LIKE 'deleted:%'
  )`;
}

function overallCtes(): Sql<unknown> {
  return sql`overall_counts AS (
    SELECT person, COUNT(*) AS games, SUM(won) AS wins FROM seats GROUP BY person
  ),
  overall_total AS (
    SELECT CAST(COUNT(*) AS BIGINT) AS total FROM overall_counts
  ),
  overall_ranked AS (
    SELECT overall_counts.person, overall_counts.wins, overall_counts.games,
      CAST(RANK() OVER (ORDER BY overall_counts.wins DESC) AS BIGINT) AS rnk,
      CAST(ROW_NUMBER() OVER (ORDER BY overall_counts.wins DESC, overall_counts.person ASC) AS BIGINT) AS rn,
      overall_total.total
    FROM overall_counts INNER JOIN overall_total ON 1 = 1
  )`;
}

function gameCtes(): Sql<unknown> {
  return sql`game_counts AS (
    SELECT game_key, fallback_fen, person, COUNT(*) AS games, SUM(won) AS wins
    FROM seats WHERE (game_key || fallback_fen) <> ''
    GROUP BY game_key, fallback_fen, person
  ),
  game_totals AS (
    SELECT game_key, CAST(COUNT(*) AS BIGINT) AS total FROM game_counts GROUP BY game_key
  ),
  game_shape AS (
    SELECT
      CAST(COUNT(DISTINCT CASE WHEN game_key <> '' THEN game_key END) AS BIGINT) AS game_count,
      CAST(COUNT(DISTINCT CASE WHEN speed_key <> '' THEN speed_key END) AS BIGINT) AS speed_count,
      CAST(COALESCE(SUM(CASE WHEN game_key = '' AND fallback_fen <> '' THEN 1 ELSE 0 END), 0) AS BIGINT) AS fallback_count
    FROM classified
  ),
  game_ranked AS (
    SELECT game_counts.game_key, game_counts.fallback_fen, game_counts.person, game_counts.wins, game_counts.games,
      CAST(RANK() OVER (PARTITION BY game_counts.game_key ORDER BY game_counts.wins DESC) AS BIGINT) AS rnk,
      CAST(ROW_NUMBER() OVER (PARTITION BY game_counts.game_key ORDER BY game_counts.wins DESC, game_counts.person ASC) AS BIGINT) AS rn,
      game_totals.total
    FROM game_counts INNER JOIN game_totals ON game_totals.game_key = game_counts.game_key
  )`;
}

export function finishedSummarySql(
  userId: string,
  viewer: string,
  controls: readonly OfferedMatchControl[]
): Sql<unknown> {
  return sql`WITH ${userFinishedGamesCte(userId)},
    ${classifiedCte(userId, controls)},
    ${seatsCte()}, ${visibleSeats(userId, viewer)},
    ${overallCtes()},
    ${gameCtes()}
    SELECT CAST(id AS TEXT) AS id, CAST(created_at AS TEXT) AS ts, CAST(time_control AS TEXT) AS tc,
      CAST(fallback_fen AS TEXT) AS f, CAST(res AS TEXT) AS res, CAST(NULL AS TEXT) AS p,
      CAST(NULL AS BIGINT) AS w, CAST(NULL AS BIGINT) AS n, CAST(NULL AS BIGINT) AS d,
      CAST(NULL AS BIGINT) AS t, CAST(NULL AS TEXT) AS g, CAST(NULL AS TEXT) AS sp, 'r' AS k
    FROM (SELECT id, created_at, time_control, fallback_fen, res FROM classified ORDER BY created_at DESC, id ASC LIMIT ${PROFILE_ACTIVITY_LIMIT}) AS recent_rows
    UNION ALL
    SELECT CAST(NULL AS TEXT) AS id, CAST(NULL AS TEXT) AS ts, CAST(NULL AS TEXT) AS tc,
      CAST(NULL AS TEXT) AS f, CAST(NULL AS TEXT) AS res, CAST(NULL AS TEXT) AS p,
      CAST(COALESCE(SUM(CASE WHEN res = 'won' THEN 1 ELSE 0 END), 0) AS BIGINT) AS w,
      CAST(COUNT(*) AS BIGINT) AS n,
      CAST(COALESCE(SUM(CASE WHEN res = 'draw' THEN 1 ELSE 0 END), 0) AS BIGINT) AS d,
      CAST(NULL AS BIGINT) AS t, CAST(NULL AS TEXT) AS g, CAST(NULL AS TEXT) AS sp, 's' AS k
    FROM classified
    UNION ALL
    SELECT CAST(NULL AS TEXT) AS id, CAST(NULL AS TEXT) AS ts, CAST(NULL AS TEXT) AS tc,
      CAST(NULL AS TEXT) AS f, CAST(NULL AS TEXT) AS res, CAST(person AS TEXT) AS p,
      CAST(wins AS BIGINT) AS w, CAST(games AS BIGINT) AS n, CAST(rnk AS BIGINT) AS d,
      CAST(total AS BIGINT) AS t, CAST(NULL AS TEXT) AS g, CAST(NULL AS TEXT) AS sp, 'o' AS k
    FROM overall_ranked WHERE CASE WHEN rn <= ${PROFILE_BOARD_LIMIT} THEN 1 WHEN person = ${userId} THEN 1 ELSE 0 END = 1
    UNION ALL
    SELECT CAST(NULL AS TEXT) AS id, CAST(NULL AS TEXT) AS ts, CAST(NULL AS TEXT) AS tc,
      CAST(fallback_fen AS TEXT) AS f, CAST(NULL AS TEXT) AS res, CAST(person AS TEXT) AS p,
      CAST(wins AS BIGINT) AS w, CAST(games AS BIGINT) AS n, CAST(rnk AS BIGINT) AS d,
      CAST(total AS BIGINT) AS t, CAST(game_key AS TEXT) AS g, CAST(NULL AS TEXT) AS sp, 'g' AS k
    FROM game_ranked INNER JOIN game_shape ON 1 = 1
    WHERE CASE
      WHEN game_shape.fallback_count > 0 THEN 1
      WHEN game_shape.game_count < 2 AND game_shape.speed_count < 2 THEN 0
      WHEN game_ranked.game_key = '' THEN 0
      WHEN game_ranked.rn <= ${PROFILE_BOARD_LIMIT} THEN 1
      WHEN game_ranked.person = ${userId} THEN 1
      ELSE 0
    END = 1
    UNION ALL
    SELECT DISTINCT CAST(NULL AS TEXT) AS id, CAST(NULL AS TEXT) AS ts, CAST(NULL AS TEXT) AS tc,
      CAST(fallback_fen AS TEXT) AS f, CAST(NULL AS TEXT) AS res, CAST(NULL AS TEXT) AS p,
      CAST(NULL AS BIGINT) AS w, CAST(NULL AS BIGINT) AS n, CAST(NULL AS BIGINT) AS d,
      CAST(NULL AS BIGINT) AS t, CAST(game_key AS TEXT) AS g, CAST(speed_key AS TEXT) AS sp, 'p' AS k
    FROM classified WHERE (speed_key || game_key || fallback_fen) <> ''`;
}

export function filteredBoardSql(
  userId: string,
  viewer: string,
  matchingControls: readonly string[]
): Sql<unknown> {
  const controlFilter = sql`time_control IN (${join(matchingControls)}) AND ${FINISHED}`;
  return sql`WITH user_games AS (
      SELECT id, outcome, winners, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE white_id = ${userId} AND ${controlFilter}
      UNION
      SELECT id, outcome, winners, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE black_id = ${userId} AND ${controlFilter}
      UNION
      SELECT id, outcome, winners, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE red_id = ${userId} AND ${controlFilter}
      UNION
      SELECT id, outcome, winners, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE blue_id = ${userId} AND ${controlFilter}
    ),
    all_seats AS (
      SELECT white_id AS person, CASE WHEN ${sideWonSql('white')} THEN 1 ELSE 0 END AS won FROM user_games WHERE white_id IS NOT NULL AND white_id <> '' AND white_id NOT LIKE 'deleted:%'
      UNION ALL
      SELECT black_id AS person, CASE WHEN ${sideWonSql('black')} THEN 1 ELSE 0 END AS won FROM user_games WHERE black_id IS NOT NULL AND black_id <> '' AND black_id NOT LIKE 'deleted:%'
      UNION ALL
      SELECT red_id AS person, CASE WHEN ${sideWonSql('red')} THEN 1 ELSE 0 END AS won FROM user_games WHERE red_id IS NOT NULL AND red_id <> '' AND red_id NOT LIKE 'deleted:%'
      UNION ALL
      SELECT blue_id AS person, CASE WHEN ${sideWonSql('blue')} THEN 1 ELSE 0 END AS won FROM user_games WHERE blue_id IS NOT NULL AND blue_id <> '' AND blue_id NOT LIKE 'deleted:%'
    ),
    ${visibleSeats(userId, viewer)}, counts AS (
      SELECT person, COUNT(*) AS games, SUM(won) AS wins FROM seats GROUP BY person
    ),
    total_rows AS (
      SELECT CAST(COUNT(*) AS BIGINT) AS t FROM counts
    ),
    ranked AS (
      SELECT counts.person AS p, CAST(counts.wins AS BIGINT) AS w, CAST(counts.games AS BIGINT) AS n,
        CAST(RANK() OVER (ORDER BY counts.wins DESC) AS BIGINT) AS d,
        CAST(ROW_NUMBER() OVER (ORDER BY counts.wins DESC, counts.person ASC) AS BIGINT) AS rn,
        total_rows.t
      FROM counts INNER JOIN total_rows ON 1 = 1
    )
    SELECT p, w, n, d, t FROM ranked WHERE CASE WHEN rn <= ${PROFILE_BOARD_LIMIT} THEN 1 WHEN p = ${userId} THEN 1 ELSE 0 END = 1 ORDER BY rn ASC`;
}

export function keptSummarySql(userId: string): Sql<unknown> {
  return sql`WITH raw_kept AS (
      SELECT id, space_id, game_id, started_at, outcome, winners, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions WHERE white_id = ${userId} AND outcome <> 'unscored' AND deleted_at IS NULL
      UNION ALL
      SELECT id, space_id, game_id, started_at, outcome, winners, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions WHERE black_id = ${userId} AND outcome <> 'unscored' AND deleted_at IS NULL
      UNION ALL
      SELECT id, space_id, game_id, started_at, outcome, winners, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions WHERE red_id = ${userId} AND outcome <> 'unscored' AND deleted_at IS NULL
      UNION ALL
      SELECT id, space_id, game_id, started_at, outcome, winners, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions WHERE blue_id = ${userId} AND outcome <> 'unscored' AND deleted_at IS NULL
    ),
    kept AS (
      SELECT id, space_id, game_id, started_at, ${viewerKeptResultSql(userId)} AS res FROM raw_kept
    )
    SELECT CAST(id AS TEXT) AS id, CAST(started_at AS TEXT) AS ts, CAST(space_id AS TEXT) AS sp,
      CAST(game_id AS TEXT) AS g, CAST(res AS TEXT) AS res,
      CAST(NULL AS BIGINT) AS n, CAST(NULL AS BIGINT) AS w, CAST(NULL AS BIGINT) AS d, 'r' AS k
    FROM (SELECT id, started_at, space_id, game_id, res FROM kept ORDER BY started_at DESC, id ASC LIMIT ${PROFILE_ACTIVITY_LIMIT}) AS recent_kept
    UNION ALL
    SELECT CAST(NULL AS TEXT) AS id, CAST(NULL AS TEXT) AS ts, CAST(NULL AS TEXT) AS sp,
      CAST(NULL AS TEXT) AS g, CAST(NULL AS TEXT) AS res,
      CAST(COUNT(*) AS BIGINT) AS n,
      CAST(COALESCE(SUM(CASE WHEN res = 'won' THEN 1 ELSE 0 END), 0) AS BIGINT) AS w,
      CAST(COALESCE(SUM(CASE WHEN res = 'draw' THEN 1 ELSE 0 END), 0) AS BIGINT) AS d, 's' AS k
    FROM kept`;
}

function fromEachSeat(
  select: (seat: Sql<unknown>) => Sql<unknown>
): Sql<unknown> {
  return join(
    GAME_SIDES.map((side) => select(ident(`${side}_id`))),
    ' UNION ALL '
  );
}

export function gamesTogetherSql(one: string, other: string): Sql<unknown> {
  const visible = sql`NOT EXISTS (SELECT 1 FROM friends_blocks WHERE deleted_at IS NULL AND (
    (blocker_id=${one} AND blocked_id=${other}) OR
    (blocker_id=${other} AND blocked_id=${one})))`;
  const together = (seat: Sql<unknown>) =>
    sql`${visible} AND ${seat} = ${one} AND ${other} IN (white_id, black_id, red_id, blue_id)`;
  const inSpaces = fromEachSeat(
    (seat) => sql`SELECT game_id, ended_at,
        '' AS fen, NULL AS time_control, NULL AS stand_ins,
        outcome, winners, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions WHERE ${together(seat)} AND deleted_at IS NULL`
  );
  const matched = fromEachSeat(
    (seat) => sql`SELECT NULL AS game_id, updated_at AS ended_at,
        fen, time_control, stand_ins,
        outcome, winners, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games WHERE ${together(seat)} AND ${FINISHED}`
  );
  return sql`${inSpaces} UNION ALL ${matched}`;
}
