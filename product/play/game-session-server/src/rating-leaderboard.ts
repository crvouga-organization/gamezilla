import sql from '@platform/sql-shared/sql';
import { rankEntries } from '@platform/sync-engine-results-shared/result-ranking';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { isProvisional } from '@product/game-matchmaking-shared/multiplayer-rating';
import {
  PROFILE_BOARD_LIMITS,
  type RatingBoard,
  type RatingFilter,
  ratingLeaderboard,
} from '@product/game-matchmaking-shared/profile-match-queries';
import {
  PUZZLE_POOL_PREFIX,
  ratingPoolChoices,
} from '@product/game-matchmaking-shared/profile-match-standings';
import { isProvisionalPuzzleRating } from '@product/game-puzzle-shared/rating';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import { USER_FRIENDS_LIST_LIMIT } from '@product/profile-shared/social-result-queries';

const PUBLIC_WINDOW = 256;

function candidates(viewer: string, filter: RatingFilter) {
  if (filter.audience === 'friends') {
    return sql`
      SELECT CASE WHEN deleted_at IS NULL THEN user_high END AS person,
        'higher' AS origin, CAST(NULL AS BIGINT) AS sample_rating, NULL AS puzzle_key
      FROM (
        SELECT user_high, deleted_at FROM friends_friendships
        WHERE user_low = ${viewer}
        ORDER BY user_high LIMIT ${USER_FRIENDS_LIST_LIMIT}
      ) AS higher_ids
      UNION ALL
      SELECT CASE WHEN deleted_at IS NULL THEN user_low END, 'lower', CAST(NULL AS BIGINT), NULL
      FROM (
        SELECT user_low, deleted_at FROM friends_friendships
        WHERE user_high = ${viewer}
        ORDER BY user_low LIMIT ${USER_FRIENDS_LIST_LIMIT}
      ) AS lower_ids`;
  }
  return filter.pool.startsWith(PUZZLE_POOL_PREFIX)
    ? sql`
      SELECT owner_id AS person, 'leaders' AS origin, rating AS sample_rating, id AS puzzle_key
      FROM chess_puzzle_profiles
      WHERE rating IS NOT NULL AND deleted_at IS NULL
      ORDER BY rating DESC, owner_id DESC, id DESC LIMIT ${PUBLIC_WINDOW}`
    : sql`
      SELECT owner_id AS person, 'leaders' AS origin, rating AS sample_rating, NULL AS puzzle_key
      FROM chess_multiplayer_ratings
      WHERE speed = ${filter.pool} AND games > 0 AND rating IS NOT NULL AND deleted_at IS NULL
      ORDER BY rating DESC, owner_id DESC LIMIT ${PUBLIC_WINDOW}`;
}

function boardSql(viewer: string, filter: RatingFilter) {
  const puzzles = filter.pool.startsWith(PUZZLE_POOL_PREFIX);
  return sql`
    WITH candidates AS (${candidates(viewer, filter)}),
    people AS (
      SELECT person, origin, sample_rating, puzzle_key, ${viewer} AS actor FROM candidates
      UNION ALL SELECT ${viewer}, 'viewer', CAST(NULL AS BIGINT), NULL, ${viewer}
    )
    SELECT c.person, c.origin, c.sample_rating, p.username, p.account_kind, r.rating, r.rating_deviation,
      r.games,
      ps.account_private, ps.profile_visibility, ps.stats_visibility,
      by_me.id AS blocked, by_them.id AS blocking
    FROM people AS c
    LEFT JOIN friends_blocks AS by_me ON by_me.blocker_id = c.actor
      AND by_me.blocked_id = c.person AND by_me.deleted_at IS NULL
    LEFT JOIN friends_blocks AS by_them ON by_them.blocked_id = c.actor
      AND by_them.blocker_id = c.person AND by_them.deleted_at IS NULL
    ${
      puzzles
        ? sql`LEFT JOIN (
          SELECT id, owner_id, rating, rating_deviation, deleted_at, CAST(NULL AS BIGINT) AS games
          FROM chess_puzzle_profiles
        ) AS r
        ON r.id = ${filter.pool.slice(PUZZLE_POOL_PREFIX.length)} || c.person
        AND r.owner_id = c.person AND (c.puzzle_key IS NULL OR c.puzzle_key = r.id)`
        : sql`LEFT JOIN chess_multiplayer_ratings AS r
        ON r.owner_id = c.person AND r.speed = ${filter.pool}`
    } AND r.deleted_at IS NULL
    LEFT JOIN profile AS p ON p.id = c.person AND p.deleted_at IS NULL
    LEFT JOIN profile_privacy_settings AS ps ON ps.owner_id = c.person AND ps.deleted_at IS NULL`;
}

type Row = Record<string, unknown>;
function visible(row: Row, friends: boolean) {
  const allowed = (value: unknown) =>
    value === null || value === 'everyone' || (friends && value === 'friends');
  return (
    row['account_kind'] !== 'synthetic' &&
    typeof row['username'] === 'string' &&
    row['username'] !== '' &&
    row['blocked'] === null &&
    row['blocking'] === null &&
    (friends || !row['account_private']) &&
    allowed(row['stats_visibility']) &&
    allowed(row['profile_visibility'])
  );
}

function settled(row: Row, puzzles: boolean) {
  const rating = Number(row['rating']);
  const provisional = puzzles
    ? isProvisionalPuzzleRating(Number(row['rating_deviation']))
    : isProvisional({ games: Number(row['games']) });
  return !provisional && rating > 0 ? rating : null;
}

function windowFull(sample: readonly Row[], friends: boolean) {
  return friends
    ? ['higher', 'lower'].some(
        (origin) =>
          sample.filter((row) => row['origin'] === origin).length ===
          USER_FRIENDS_LIST_LIMIT
      )
    : sample.length === PUBLIC_WINDOW;
}

function standings(
  rows: readonly Row[],
  viewer: string,
  filter: RatingFilter
): RatingBoard {
  const friends = filter.audience === 'friends';
  const puzzles = filter.pool.startsWith(PUZZLE_POOL_PREFIX);
  const own = rows.find((row) => row['origin'] === 'viewer');
  const hidden = own === undefined || (!friends && !visible(own, false));
  const rating = own ? settled(own, puzzles) : null;
  const sample = rows.filter((row) => row['origin'] !== 'viewer');
  const limited = windowFull(sample, friends);
  const known =
    friends ||
    !limited ||
    (rating !== null &&
      sample.some((row) => Number(row['sample_rating']) <= rating));
  const ranked = rankEntries(
    rows.flatMap((row) => {
      const id = String(row['person']);
      const score = settled(row, puzzles);
      if (score === null) return [];
      if (id === viewer) {
        if (row['origin'] !== 'viewer' || hidden || !known) return [];
      } else if (!visible(row, friends)) return [];
      return [{ id, score, name: String(row['username'] ?? '') }];
    })
  );
  const mine = ranked.find((row) => row.id === viewer);
  return {
    entries: ranked.slice(0, PROFILE_BOARD_LIMITS.players).map((row) => ({
      person: row.id,
      mine: row.id === viewer,
      name: row.name,
      rank: row.rank,
      rating: row.score,
    })),
    self: {
      rating,
      rank: mine?.rank ?? null,
      games: puzzles ? null : Number(own?.['games'] ?? 0),
      hidden,
    },
    limited,
  };
}

export function ratingLeaderboardRunner(loadRules: () => Promise<TurnGames>) {
  const permitted = queryRequires(PERMISSION.matchmakingView);
  return implementQuery(ratingLeaderboard, {
    singleStatement: true,
    async authorize(ctx, { pool }) {
      return (
        (await permitted(ctx)) &&
        ratingPoolChoices(await loadRules()).some(
          (choice) => choice.pool === pool
        )
      );
    },
    async run({ db, env }, filter) {
      return standings(
        await db.query(boardSql(env.actorId, filter)),
        env.actorId,
        filter
      );
    },
  });
}
