import { writtenText } from '@libs/moderation-shared-ts/user-written';
import type { ActivityFeedItem } from '@libs/profile-shared-ts/social-result-queries';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { wireInstant } from '@pkgs/sync-engine-results-shared-ts/result-values';
import { spaceActivityCtes } from './space-activity-sql';

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

export function emptyItem(
  id: string,
  kind: ActivityFeedItem['kind'],
  createdAt: string
): ActivityFeedItem {
  return {
    id,
    targetKey: id,
    kind,
    createdAt,
    lessonId: null,
    puzzleTitle: null,
    gameId: null,
    matchResult: null,
    relatedUserId: null,
    relatedUsername: null,
    spaceId: null,
    spaceTitle: null,
    reactions: [],
    myReaction: null,
  };
}

function friendLowArm(userId: string): Sql<unknown> {
  return sql`
    SELECT id, created_at, user_high AS friend_id
    FROM friends_friendships
    WHERE user_low = ${userId} AND deleted_at IS NULL
  `;
}

function friendHighArm(userId: string): Sql<unknown> {
  return sql`
    SELECT id, created_at, user_low AS friend_id
    FROM friends_friendships
    WHERE user_high = ${userId} AND deleted_at IS NULL
  `;
}

function friendActivity(userId: string): Sql<unknown> {
  return sql`, friend_edges AS (
    ${friendLowArm(userId)}
    UNION ALL
    ${friendHighArm(userId)}
  ), recent_friend_rows AS (
    SELECT e.id, e.created_at, e.friend_id, p.username AS friend_username
    FROM friend_edges AS e
    LEFT JOIN profile AS p ON p.id = e.friend_id
    ORDER BY e.created_at DESC, e.id ASC, e.friend_id ASC, p.id ASC
    LIMIT 8
  )`;
}

function friendRows(): Sql<unknown> {
  return sql`UNION ALL
    SELECT 'friendship' AS src, id, created_at, friend_id AS related_id, friend_username AS related_name
    FROM recent_friend_rows`;
}

function spaceRows(): Sql<unknown> {
  return sql`UNION ALL
    SELECT 'space' AS src, id, created_at, id AS related_id, title AS related_name
    FROM hosted_spaces
    UNION ALL
    SELECT 'space_joined' AS src, id, created_at, id AS related_id, title AS related_name
    FROM joined_spaces`;
}

function userJoined(userId: string): Sql<unknown> {
  return sql`user_joined AS (
    SELECT id, created_at
    FROM profile
    WHERE id = ${userId} AND deleted_at IS NULL
    LIMIT 1
  )`;
}

function activityQuery(
  userId: string,
  flags: { readonly canFriends: boolean; readonly canPresence: boolean }
): Sql<unknown> {
  if (flags.canFriends && flags.canPresence) {
    return sql`WITH ${userJoined(userId)} ${friendActivity(userId)}, ${spaceActivityCtes(userId)}
      SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined
      ${friendRows()} ${spaceRows()}`;
  }
  if (flags.canFriends) {
    return sql`WITH ${userJoined(userId)} ${friendActivity(userId)}
      SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined
      ${friendRows()}`;
  }
  if (flags.canPresence) {
    return sql`WITH ${userJoined(userId)}, ${spaceActivityCtes(userId)}
      SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined
      ${spaceRows()}`;
  }
  return sql`WITH ${userJoined(userId)}
    SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined`;
}

export function coreSocialActivitySql(
  userId: string,
  flags: {
    readonly canFriends: boolean;
    readonly canPresence: boolean;
  }
): Sql<unknown> {
  return activityQuery(userId, flags);
}

export function userMatchesSql(userId: string): Sql<unknown> {
  return sql`
    WITH user_matches AS (
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id, created_at
      FROM chess_multiplayer_games
      WHERE white_id = ${userId} AND outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id, created_at
      FROM chess_multiplayer_games
      WHERE black_id = ${userId} AND outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id, created_at
      FROM chess_multiplayer_games
      WHERE red_id = ${userId} AND outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id, created_at
      FROM chess_multiplayer_games
      WHERE blue_id = ${userId} AND outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL
    )
    SELECT id, outcome, white_id, black_id, red_id, blue_id, created_at
    FROM user_matches
    ORDER BY created_at DESC, id ASC LIMIT 10
  `;
}

export function userLessonsSql(userId: string): Sql<unknown> {
  return sql`
    SELECT id, game_id, lesson_id, created_at
    FROM game_lesson_completions
    WHERE owner_id = ${userId} AND deleted_at IS NULL
    ORDER BY created_at DESC, id ASC LIMIT 10
  `;
}

export function userPuzzlesSql(userId: string): Sql<unknown> {
  return sql`
    WITH content_solves AS (
      SELECT c.id, c.created_at, r.game_id, r.title
      FROM puzzle_content_completions AS c
      LEFT JOIN puzzle_content_revisions AS r ON r.id = c.puzzle_revision_id
      WHERE c.owner_id = ${userId} AND c.deleted_at IS NULL
      ORDER BY c.created_at DESC, c.id ASC, r.id ASC LIMIT 10
    ),
    content_pubs AS (
      SELECT p.id, p.published_at AS created_at, p.game_id, r.title
      FROM puzzle_content_publications AS p
      LEFT JOIN puzzle_content_revisions AS r ON r.id = p.published_revision_id
      WHERE p.owner_id = ${userId} AND p.status = 'published' AND p.deleted_at IS NULL
      ORDER BY p.published_at DESC, p.id ASC, r.id ASC LIMIT 6
    ),
    chess_solves AS (
      SELECT e.id, e."at" AS created_at, 'chess' AS game_id, NULL AS title
      FROM chess_puzzle_rating_events AS e
      WHERE e.owner_id = ${userId} AND e.outcome = 'solved' AND e.deleted_at IS NULL
      ORDER BY e."at" DESC, e.id ASC LIMIT 10
    )
    SELECT 'puzzle' AS src, id, created_at, game_id, title FROM content_solves
    UNION ALL
    SELECT 'publication' AS src, id, created_at, game_id, title FROM content_pubs
    UNION ALL
    SELECT 'chess_puzzle' AS src, id, created_at, game_id, title FROM chess_solves
  `;
}

function mapCoreRow(row: Record<string, unknown>): ActivityFeedItem | null {
  const src = String(row['src'] ?? '');
  const rawId = String(row['id'] ?? '');
  const createdAt = wireInstant(row['created_at']);
  if (src === 'joined') {
    return emptyItem(`joined:${rawId}`, 'joined', createdAt);
  }
  if (src === 'friendship') {
    return {
      ...emptyItem(`friendship:${rawId}`, 'friendship', createdAt),
      relatedUserId: strOrNull(row['related_id']),
      relatedUsername: writtenText('username', row['related_name']),
    };
  }
  if (src === 'space' || src === 'space_joined') {
    return {
      ...emptyItem(`${src}:${rawId}`, src, createdAt),
      spaceId: rawId,
      spaceTitle: writtenText('spaceTitle', row['related_name']),
    };
  }
  return null;
}

export function mapCoreSocialToFeed(
  rows: readonly Record<string, unknown>[]
): ActivityFeedItem[] {
  const items: ActivityFeedItem[] = [];
  for (const row of rows) {
    const mapped = mapCoreRow(row);
    if (mapped !== null) items.push(mapped);
  }
  return items;
}

export function mapLessonsToFeed(
  rows: readonly Record<string, unknown>[]
): ActivityFeedItem[] {
  return rows.map((row) => ({
    ...emptyItem(
      `lesson:${String(row['id'] ?? '')}`,
      'lesson',
      wireInstant(row['created_at'])
    ),
    gameId: strOrNull(row['game_id']),
    lessonId: strOrNull(row['lesson_id']),
  }));
}

export type ActivityFlags = {
  readonly canMatches: boolean;
  readonly canFriends: boolean;
  readonly canPresence: boolean;
};

function feedUserJoined(userId: string) {
  return sql`user_joined AS (
    SELECT id, created_at
    FROM profile
    WHERE id = ${userId} AND deleted_at IS NULL
    LIMIT 1
  )`;
}

function feedFriendActivity(userId: string) {
  return sql`, friend_edges AS (
    ${friendLowArm(userId)}
    UNION ALL
    ${friendHighArm(userId)}
  ), recent_friend_rows AS (
    SELECT e.id, e.created_at, e.friend_id, p.username AS friend_username
    FROM friend_edges AS e
    LEFT JOIN profile AS p ON p.id = e.friend_id
    ORDER BY e.created_at DESC, e.id ASC, e.friend_id ASC, p.id ASC
    LIMIT 8
  )`;
}

function feedFriendRows() {
  return sql`UNION ALL
    SELECT 'friendship' AS src, id, created_at, friend_id AS related_id, friend_username AS related_name
    FROM recent_friend_rows`;
}

function feedSpaceRows() {
  return sql`UNION ALL
    SELECT 'space' AS src, id, created_at, id AS related_id, title AS related_name
    FROM hosted_spaces
    UNION ALL
    SELECT 'space_joined' AS src, id, created_at, id AS related_id, title AS related_name
    FROM joined_spaces`;
}

function feedCoreSql(
  userId: string,
  flags: { readonly canFriends: boolean; readonly canPresence: boolean }
) {
  if (flags.canFriends && flags.canPresence) {
    return sql`WITH ${feedUserJoined(userId)} ${feedFriendActivity(userId)}, ${spaceActivityCtes(userId)}
      SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined
      ${feedFriendRows()} ${feedSpaceRows()}`;
  }
  if (flags.canFriends) {
    return sql`WITH ${feedUserJoined(userId)} ${feedFriendActivity(userId)}
      SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined
      ${feedFriendRows()}`;
  }
  if (flags.canPresence) {
    return sql`WITH ${feedUserJoined(userId)}, ${spaceActivityCtes(userId)}
      SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined
      ${feedSpaceRows()}`;
  }
  return sql`WITH ${feedUserJoined(userId)}
    SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined`;
}

function matchActivityRows() {
  return sql`UNION ALL
    SELECT id, 'match', 'match', created_at, NULL, NULL, NULL, NULL, NULL,
      outcome, white_id, black_id, red_id, blue_id
    FROM match_activity`;
}

function activityFeedWithMatchesSql(userId: string, flags: ActivityFlags) {
  const lessons = userLessonsSql(userId);
  const puzzles = userPuzzlesSql(userId);
  return sql`
    WITH core_activity AS (${feedCoreSql(userId, flags)}),
      lesson_activity AS (${lessons}),
      puzzle_activity AS (${puzzles}),
      match_activity AS (${userMatchesSql(userId)}),
      feed_items AS (
        SELECT id, 'core' AS activity_source, src, created_at, related_id, related_name,
          NULL AS game_id, NULL AS lesson_id, NULL AS title,
          NULL AS outcome, NULL AS white_id, NULL AS black_id, NULL AS red_id, NULL AS blue_id
        FROM core_activity
        UNION ALL
        SELECT id, 'lesson', 'lesson', created_at, NULL, NULL, game_id, lesson_id, NULL,
          NULL, NULL, NULL, NULL, NULL
        FROM lesson_activity
        UNION ALL
        SELECT id, 'puzzle', src, created_at, NULL, NULL, game_id, NULL, title,
          NULL, NULL, NULL, NULL, NULL
        FROM puzzle_activity
        ${matchActivityRows()}
      ),
      feed_keys AS (
        SELECT (src || ':' || id) AS target_key
        FROM feed_items
      )
    SELECT id, activity_source, src, created_at, related_id, related_name,
      game_id, lesson_id, title, outcome, white_id, black_id, red_id, blue_id
    FROM feed_items
    UNION ALL
    SELECT r.target_key AS id, 'reaction' AS activity_source, r.emoji AS src, r.created_at,
      r.user_id AS related_id, NULL AS related_name,
      NULL AS game_id, NULL AS lesson_id, NULL AS title,
      NULL AS outcome, NULL AS white_id, NULL AS black_id, NULL AS red_id, NULL AS blue_id
    FROM profile_activity_reactions AS r
    WHERE r.target_key IN (SELECT target_key FROM feed_keys)
      AND r.deleted_at IS NULL
  `;
}

function activityFeedWithoutMatchesSql(userId: string, flags: ActivityFlags) {
  const lessons = userLessonsSql(userId);
  const puzzles = userPuzzlesSql(userId);
  return sql`
    WITH core_activity AS (${feedCoreSql(userId, flags)}),
      lesson_activity AS (${lessons}),
      puzzle_activity AS (${puzzles}),
      feed_items AS (
        SELECT id, 'core' AS activity_source, src, created_at, related_id, related_name,
          NULL AS game_id, NULL AS lesson_id, NULL AS title,
          NULL AS outcome, NULL AS white_id, NULL AS black_id, NULL AS red_id, NULL AS blue_id
        FROM core_activity
        UNION ALL
        SELECT id, 'lesson', 'lesson', created_at, NULL, NULL, game_id, lesson_id, NULL,
          NULL, NULL, NULL, NULL, NULL
        FROM lesson_activity
        UNION ALL
        SELECT id, 'puzzle', src, created_at, NULL, NULL, game_id, NULL, title,
          NULL, NULL, NULL, NULL, NULL
        FROM puzzle_activity
      ),
      feed_keys AS (
        SELECT (src || ':' || id) AS target_key
        FROM feed_items
      )
    SELECT id, activity_source, src, created_at, related_id, related_name,
      game_id, lesson_id, title, outcome, white_id, black_id, red_id, blue_id
    FROM feed_items
    UNION ALL
    SELECT r.target_key AS id, 'reaction' AS activity_source, r.emoji AS src, r.created_at,
      r.user_id AS related_id, NULL AS related_name,
      NULL AS game_id, NULL AS lesson_id, NULL AS title,
      NULL AS outcome, NULL AS white_id, NULL AS black_id, NULL AS red_id, NULL AS blue_id
    FROM profile_activity_reactions AS r
    WHERE r.target_key IN (SELECT target_key FROM feed_keys)
      AND r.deleted_at IS NULL
  `;
}

export function activityFeedSql(userId: string, flags: ActivityFlags) {
  return flags.canMatches
    ? activityFeedWithMatchesSql(userId, flags)
    : activityFeedWithoutMatchesSql(userId, flags);
}

export function mapPuzzlesToFeed(
  rows: readonly Record<string, unknown>[]
): ActivityFeedItem[] {
  const items: ActivityFeedItem[] = [];
  for (const row of rows) {
    const src = String(row['src'] ?? '');
    const rawId = String(row['id'] ?? '');
    const createdAt = wireInstant(row['created_at']);
    const gameId = strOrNull(row['game_id']);
    const puzzleTitle = writtenText('puzzleTitle', row['title']);
    if (src === 'publication') {
      items.push({
        ...emptyItem(`publication:${rawId}`, 'publication', createdAt),
        gameId,
        puzzleTitle,
      });
    } else if (src === 'puzzle' || src === 'chess_puzzle') {
      items.push({
        ...emptyItem(`${src}:${rawId}`, 'puzzle', createdAt),
        gameId,
        puzzleTitle,
      });
    }
  }
  return items;
}
