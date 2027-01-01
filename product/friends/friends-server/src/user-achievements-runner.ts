import sql from '@platform/sql-shared/sql';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { readPersonScope } from '@product/permissions-shared/access-scope';
import { scopedDeciderForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  type AchievementFacts,
  userAchievements,
} from '@product/profile-shared/user-achievements-query';
import {
  mhBlackDiffSql,
  mhControlSql,
  mhGameKindSql,
  mhOutcomeSql,
  mhRatedPred,
  mhStandInsSql,
  mhWhiteDiffSql,
  mhWinnersOrNullSql,
} from './match-history-sql-compat';
import { isMissingRelation } from './missing-relation';

function compactAchievementArms(userId: string) {
  const isFriend = sql`((mh.meta / 268435456) % 2) <> 0`;
  const ctrl = sql`CASE WHEN ${isFriend} THEN NULL ELSE ${mhControlSql()} END`;
  const game = sql`CASE WHEN ${isFriend} THEN ${mhGameKindSql()} ELSE NULL END`;
  const stakes = sql`CASE WHEN ${isFriend} THEN NULL WHEN ${mhRatedPred()} THEN 'rated' ELSE 'casual' END`;
  return sql`
    UNION ALL
    SELECT ${ctrl}, ${game}, ${mhOutcomeSql()}, ${mhWinnersOrNullSql()}, 'white',
      mh.rematch_of, ${stakes}, ${mhWhiteDiffSql()}, ${mhStandInsSql()}
    FROM match_history AS mh WHERE mh.white_id = ${userId} AND (mh.meta % 16) = 1 AND mh.deleted_at IS NULL
    UNION ALL
    SELECT ${ctrl}, ${game}, ${mhOutcomeSql()}, ${mhWinnersOrNullSql()}, 'black',
      mh.rematch_of, ${stakes}, ${mhBlackDiffSql()}, ${mhStandInsSql()}
    FROM match_history AS mh WHERE mh.black_id = ${userId} AND (mh.meta % 16) = 1 AND mh.deleted_at IS NULL
    UNION ALL
    SELECT ${ctrl}, ${game}, ${mhOutcomeSql()}, ${mhWinnersOrNullSql()},
      CASE es.seat WHEN 2 THEN 'red' ELSE 'blue' END,
      mh.rematch_of, ${stakes}, 0, ${mhStandInsSql()}
    FROM match_history_extra_seats AS es
    INNER JOIN match_history AS mh ON mh.id = es.match_id
    WHERE es.owner_id = ${userId} AND es.deleted_at IS NULL AND (mh.meta % 16) = 1 AND mh.deleted_at IS NULL`;
}

function settledGames(userId: string, includeCompact: boolean) {
  return sql`WITH seated AS (
    SELECT time_control AS control, NULL AS game, outcome, winners, 'white' AS side,
      rematch_of, stakes, white_rating_diff AS gain, stand_ins
    FROM chess_multiplayer_games WHERE white_id = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT time_control, NULL, outcome, winners, 'black', rematch_of, stakes, black_rating_diff, stand_ins
    FROM chess_multiplayer_games WHERE black_id = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT time_control, NULL, outcome, winners, 'red', rematch_of, stakes, red_rating_diff, stand_ins
    FROM chess_multiplayer_games WHERE red_id = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT time_control, NULL, outcome, winners, 'blue', rematch_of, stakes, blue_rating_diff, stand_ins
    FROM chess_multiplayer_games WHERE blue_id = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT NULL, game_id, outcome, winners, 'white', NULL, NULL, 0, NULL
    FROM game_finished_sessions WHERE white_id = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT NULL, game_id, outcome, winners, 'black', NULL, NULL, 0, NULL
    FROM game_finished_sessions WHERE black_id = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT NULL, game_id, outcome, winners, 'red', NULL, NULL, 0, NULL
    FROM game_finished_sessions WHERE red_id = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT NULL, game_id, outcome, winners, 'blue', NULL, NULL, 0, NULL
    FROM game_finished_sessions WHERE blue_id = ${userId} AND deleted_at IS NULL
    ${includeCompact ? compactAchievementArms(userId) : sql``}
  ), results AS (
    SELECT control, game, outcome, winners, rematch_of, stakes, gain,
      CASE WHEN (',' || COALESCE(winners,outcome) || ',') LIKE ('%,' || side || ',%') THEN 1 ELSE 0 END AS won
    FROM seated
    WHERE outcome IN ('white','black','red','blue','draw')
      AND (',' || COALESCE(stand_ins, '') || ',') NOT LIKE ('%,' || side || ',%')
  )
  SELECT control, game, MAX(won) AS won,
    MAX(CASE WHEN outcome = 'draw' AND winners IS NULL THEN 1 ELSE 0 END) AS drew,
    MAX(CASE WHEN won = 1 AND winners LIKE '%,%' THEN 1 ELSE 0 END) AS shared_win,
    MAX(CASE WHEN rematch_of IS NOT NULL THEN 1 ELSE 0 END) AS rematched,
    MAX(CASE WHEN COALESCE(stakes, 'rated') = 'rated' AND gain > 0 THEN 1 ELSE 0 END) AS gained
  FROM results GROUP BY control, game`;
}

function gameOf(row: Record<string, unknown>): string | undefined {
  if (typeof row['game'] === 'string') return row['game'];
  const control = row['control'];
  if (typeof control !== 'string') return undefined;
  if (control.includes('/')) return control.split('/')[0];
  return /^\d+(?:\+\d+|d)$/.test(control) ? 'chess' : undefined;
}

function facts(rows: readonly Record<string, unknown>[]): AchievementFacts {
  const played = new Set<string>();
  const won = new Set<string>();
  const inSpaces = new Set<string>();
  let drew = false;
  let rematched = false;
  let gainedRating = false;
  let sharedWin = false;
  for (const row of rows) {
    const id = gameOf(row);
    if (!id) continue;
    played.add(id);
    if (row['game']) inSpaces.add(id);
    if (Number(row['won']) === 1) won.add(id);
    drew ||= Number(row['drew']) === 1;
    rematched ||= Number(row['rematched']) === 1;
    gainedRating ||= Number(row['gained']) === 1;
    sharedWin ||= Number(row['shared_win']) === 1;
  }
  return {
    played: [...played].sort(),
    won: [...won].sort(),
    inSpaces: [...inSpaces].sort(),
    drew,
    rematched,
    gainedRating,
    sharedWin,
  };
}

export const userAchievementsRunner = implementQuery(userAchievements, {
  singleStatement: true,
  async authorize({ db, env }, { userId }) {
    if (!env.actorId) return false;
    const person = await readPersonScope(db, {
      viewerId: env.actorId,
      targetId: userId,
    });
    if (person.relation !== 'self' && person.relation !== 'friend')
      return false;
    const nowMs = env.now().getTime();
    const decide = await scopedDeciderForActor(db, {
      identity: env,
      nowMs,
      clientAtMs: nowMs,
    });
    return [
      PERMISSION.profileView,
      PERMISSION.profileViewStats,
      PERMISSION.profileViewMatches,
    ].every((key) => decide(key, { person }).allowed);
  },
  async run({ db }, { userId }) {
    try {
      return facts(await db.query(settledGames(userId, true)));
    } catch (error) {
      if (!isMissingRelation(error)) throw error;
      return facts(await db.query(settledGames(userId, false)));
    }
  },
});
