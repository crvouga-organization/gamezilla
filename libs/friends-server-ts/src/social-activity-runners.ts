import { writtenText } from '@libs/moderation-shared-ts/user-written';
import {
  type PersonScope,
  readPersonScope,
} from '@libs/permissions-shared-ts/access-scope';
import {
  type ScopedDecider,
  scopedDeciderForActor,
} from '@libs/permissions-shared-ts/decide-for-actor';
import {
  type AppGrantKey,
  PERMISSION,
} from '@libs/permissions-shared-ts/permission-catalog';
import {
  hasCachedAccess,
  readAccess,
} from '@libs/permissions-shared-ts/read-access';
import {
  type ActivityFeedItem,
  USER_ACTIVITY_FEED_LIMIT,
  USER_FRIENDS_LIST_LIMIT,
  type UserFriendEntry,
  userActivityFeed,
  userFriendsList,
} from '@libs/profile-shared-ts/social-result-queries';
import type { ReactionEmoji } from '@libs/profile-shared-ts/social-types';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import { wireInstant } from '@pkgs/sync-engine-results-shared-ts/result-values';
import { implementQuery } from '@pkgs/sync-engine-server-ts/implement-query';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import { isMissingRelation, rowsOrEmpty } from './missing-relation';
import {
  coreSocialActivitySql,
  emptyItem,
  mapCoreSocialToFeed,
  mapLessonsToFeed,
  mapPuzzlesToFeed,
  userLessonsSql,
  userMatchesSql,
  userPuzzlesSql,
} from './social-activity-sql';
import {
  otherActivityFeedWithScopeSql,
  otherFriendListWithScopeSql,
  parseActivityScopeRow,
  parseFriendsScopeRow,
} from './social-scope-sql';

type QueryDb = QueryCtx['db'];

function asReactionEmoji(raw: unknown): ReactionEmoji | null {
  if (
    raw === 'heart' ||
    raw === 'fire' ||
    raw === 'clap' ||
    raw === 'trophy' ||
    raw === 'gg'
  ) {
    return raw;
  }
  return null;
}

function applyReactionsToItems(
  items: readonly ActivityFeedItem[],
  viewerId: string,
  rows: readonly Record<string, unknown>[]
): ActivityFeedItem[] {
  if (items.length === 0) return [];
  const countsByKey = new Map<string, Map<ReactionEmoji, number>>();
  const mineByKey = new Map<string, ReactionEmoji>();
  for (const row of rows) {
    const targetKey = String(row['target_key'] ?? '');
    const emoji = asReactionEmoji(row['emoji']);
    if (emoji === null) continue;
    let map = countsByKey.get(targetKey);
    if (map === undefined) {
      map = new Map();
      countsByKey.set(targetKey, map);
    }
    map.set(emoji, (map.get(emoji) ?? 0) + 1);
    if (String(row['user_id'] ?? '') === viewerId)
      mineByKey.set(targetKey, emoji);
  }
  return items.map((item) => {
    const map = countsByKey.get(item.targetKey);
    const reactions =
      map === undefined
        ? []
        : Array.from(map.entries()).map(([emoji, count]) => ({ emoji, count }));
    return {
      ...item,
      reactions,
      myReaction: mineByKey.get(item.targetKey) ?? null,
    };
  });
}

async function attachReactions(
  db: QueryDb,
  viewerId: string,
  items: readonly ActivityFeedItem[]
): Promise<ActivityFeedItem[]> {
  if (items.length === 0) return [];
  const keys = items.map((item) => item.targetKey);
  const rows = await rowsOrEmpty(
    db,
    sql`
      SELECT target_key, user_id, emoji FROM profile_activity_reactions
      WHERE target_key IN (${join(keys)}) AND deleted_at IS NULL
    `
  );
  return applyReactionsToItems(items, viewerId, rows);
}

function matchResultOf(
  row: Record<string, unknown>,
  userId: string
): 'won' | 'lost' | 'draw' {
  const outcome = String(row['outcome'] ?? '');
  if (outcome === 'draw') return 'draw';
  const winnerMap: Record<string, unknown> = {
    white: row['white_id'],
    black: row['black_id'],
    red: row['red_id'],
    blue: row['blue_id'],
  };
  return String(winnerMap[outcome] ?? '') === userId ? 'won' : 'lost';
}

function mapMatchesToFeed(
  userId: string,
  matches: readonly Record<string, unknown>[]
): ActivityFeedItem[] {
  return matches.map((match) => ({
    ...emptyItem(
      `match:${String(match['id'] ?? '')}`,
      'match',
      wireInstant(match['created_at'])
    ),
    matchResult: matchResultOf(match, userId),
  }));
}

type ActivityFlags = {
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

function friendLowArm(userId: string) {
  return sql`
    SELECT id, created_at, user_high AS friend_id
    FROM friends_friendships
    WHERE user_low = ${userId} AND deleted_at IS NULL
  `;
}

function friendHighArm(userId: string) {
  return sql`
    SELECT id, created_at, user_low AS friend_id
    FROM friends_friendships
    WHERE user_high = ${userId} AND deleted_at IS NULL
  `;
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

function feedSpaceActivity(userId: string) {
  return sql`, hosted_spaces AS (
    SELECT id, title, created_at
    FROM spaces
    WHERE host_id = ${userId} AND deleted_at IS NULL
    ORDER BY created_at DESC, id ASC LIMIT 6
  ), joined_spaces AS (
    SELECT s.id, s.title, su.created_at
    FROM spaces_users AS su
    INNER JOIN spaces AS s ON s.id = su.space_id
    WHERE su.user_id = ${userId}
      AND su.joined = ${true}
      AND su.deleted_at IS NULL
      AND s.deleted_at IS NULL
      AND s.host_id != ${userId}
    ORDER BY su.created_at DESC, su.id ASC, s.id ASC LIMIT 6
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
    return sql`WITH ${feedUserJoined(userId)} ${feedFriendActivity(userId)} ${feedSpaceActivity(userId)}
      SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined
      ${feedFriendRows()} ${feedSpaceRows()}`;
  }
  if (flags.canFriends) {
    return sql`WITH ${feedUserJoined(userId)} ${feedFriendActivity(userId)}
      SELECT 'joined' AS src, id, created_at, NULL AS related_id, NULL AS related_name FROM user_joined
      ${feedFriendRows()}`;
  }
  if (flags.canPresence) {
    return sql`WITH ${feedUserJoined(userId)} ${feedSpaceActivity(userId)}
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

function activityFeedSql(userId: string, flags: ActivityFlags) {
  return flags.canMatches
    ? activityFeedWithMatchesSql(userId, flags)
    : activityFeedWithoutMatchesSql(userId, flags);
}

type ActivitySourcesResult = {
  readonly coreRows: readonly Record<string, unknown>[];
  readonly lessons: readonly Record<string, unknown>[];
  readonly puzzles: readonly Record<string, unknown>[];
  readonly matches: readonly Record<string, unknown>[];
  readonly reactions: readonly Record<string, unknown>[] | null;
};

function splitActivityRows(
  rows: readonly Record<string, unknown>[],
  flags: ActivityFlags
): ActivitySourcesResult {
  const reactionRows = rows
    .filter((row) => row['activity_source'] === 'reaction')
    .map((row) => ({
      target_key: row['id'],
      user_id: row['related_id'],
      emoji: row['src'],
    }));
  const coreRows = rows.filter((row) => {
    if (row['activity_source'] !== 'core') return false;
    const src = row['src'];
    if (src === 'friendship' && !flags.canFriends) return false;
    if ((src === 'space' || src === 'space_joined') && !flags.canPresence) {
      return false;
    }
    return true;
  });
  return {
    coreRows,
    lessons: rows.filter((row) => row['activity_source'] === 'lesson'),
    puzzles: rows.filter((row) => row['activity_source'] === 'puzzle'),
    matches: flags.canMatches
      ? rows.filter((row) => row['activity_source'] === 'match')
      : [],
    reactions: reactionRows,
  };
}

async function fetchActivitySourcesFallback(
  db: QueryDb,
  userId: string,
  flags: ActivityFlags
): Promise<ActivitySourcesResult> {
  const [coreRows, lessons, puzzles, matches] = await Promise.all([
    db.query(coreSocialActivitySql(userId, flags)),
    rowsOrEmpty(db, userLessonsSql(userId)),
    rowsOrEmpty(db, userPuzzlesSql(userId)),
    flags.canMatches ? rowsOrEmpty(db, userMatchesSql(userId)) : [],
  ]);
  return { coreRows, lessons, puzzles, matches, reactions: null };
}

async function fetchActivitySources(
  db: QueryDb,
  userId: string,
  flags: ActivityFlags
): Promise<ActivitySourcesResult> {
  try {
    const rows = await db.query(activityFeedSql(userId, flags));
    return splitActivityRows(rows, flags);
  } catch (err) {
    if (!isMissingRelation(err)) throw err;
    return fetchActivitySourcesFallback(db, userId, flags);
  }
}

function compareDescIso(a: ActivityFeedItem, b: ActivityFeedItem): number {
  if (b.createdAt < a.createdAt) return -1;
  if (b.createdAt > a.createdAt) return 1;
  return 0;
}

function makeAccessChecker(decide: ScopedDecider, person: PersonScope) {
  return (key: AppGrantKey, sections?: PersonScope['sections']) =>
    decide(key, {
      person: { ...person, sections: { ...person.sections, ...sections } },
    }).allowed;
}

async function authorizeReadAccess({ db, env }: QueryCtx): Promise<boolean> {
  if (env.actorId.length === 0) return false;
  if (!hasCachedAccess(db, env)) {
    await readAccess(db, env, env.now().getTime());
  }
  return true;
}

async function buildFeedResponse(
  db: QueryDb,
  viewerId: string,
  userId: string,
  sources: ActivitySourcesResult
) {
  const combined = [
    ...mapCoreSocialToFeed(sources.coreRows),
    ...mapMatchesToFeed(userId, sources.matches),
    ...mapLessonsToFeed(sources.lessons),
    ...mapPuzzlesToFeed(sources.puzzles),
  ]
    .sort(compareDescIso)
    .slice(0, USER_ACTIVITY_FEED_LIMIT);
  const items =
    sources.reactions !== null
      ? applyReactionsToItems(combined, viewerId, sources.reactions)
      : await attachReactions(db, viewerId, combined);
  return { restricted: false, items };
}

async function runSelfActivityFeed(
  ctx: Pick<QueryCtx, 'db' | 'env'>,
  userId: string
) {
  const nowMs = ctx.env.now().getTime();
  const decide = await scopedDeciderForActor(ctx.db, {
    identity: ctx.env,
    nowMs,
    clientAtMs: nowMs,
  });
  const can = makeAccessChecker(decide, {
    relation: 'self',
    friendInCommon: false,
  });
  if (!can(PERMISSION.profileViewActivity)) {
    return { restricted: true, items: [] };
  }
  const sources = await fetchActivitySources(ctx.db, userId, {
    canMatches: can(PERMISSION.profileViewMatches),
    canFriends: can(PERMISSION.profileViewFriends),
    canPresence: can(PERMISSION.profileViewPresence),
  });
  return buildFeedResponse(ctx.db, ctx.env.actorId, userId, sources);
}

async function runOtherActivityFeed(
  ctx: Pick<QueryCtx, 'db' | 'env'>,
  userId: string
) {
  const viewerId = ctx.env.actorId;
  const nowMs = ctx.env.now().getTime();
  const [combinedResult, decide] = await Promise.all([
    ctx.db.query(otherActivityFeedWithScopeSql(viewerId, userId)).then(
      (rows) => ({ ok: true as const, rows }),
      (err: unknown) => {
        if (!isMissingRelation(err)) throw err;
        return { ok: false as const };
      }
    ),
    scopedDeciderForActor(ctx.db, {
      identity: ctx.env,
      nowMs,
      clientAtMs: nowMs,
    }),
  ]);
  const person = combinedResult.ok
    ? parseActivityScopeRow(combinedResult.rows)
    : await readPersonScope(ctx.db, { viewerId, targetId: userId });
  const can = makeAccessChecker(decide, person);
  if (!can(PERMISSION.profileViewActivity)) {
    return { restricted: true, items: [] };
  }
  const flags: ActivityFlags = {
    canMatches: can(PERMISSION.profileViewMatches),
    canFriends: can(PERMISSION.profileViewFriends),
    canPresence: can(PERMISSION.profileViewPresence),
  };
  const sources = combinedResult.ok
    ? splitActivityRows(combinedResult.rows, flags)
    : await fetchActivitySourcesFallback(ctx.db, userId, flags);
  return buildFeedResponse(ctx.db, viewerId, userId, sources);
}

export const userActivityFeedRunner = implementQuery(userActivityFeed, {
  singleStatement: true,
  authorize: authorizeReadAccess,
  run(ctx, { userId }) {
    return ctx.env.actorId === userId
      ? runSelfActivityFeed(ctx, userId)
      : runOtherActivityFeed(ctx, userId);
  },
});

function friendRelation(raw: unknown): UserFriendEntry['relation'] {
  if (
    raw === 'self' ||
    raw === 'friend' ||
    raw === 'outgoing' ||
    raw === 'incoming' ||
    raw === 'none'
  ) {
    return raw;
  }
  return 'none';
}

function targetLow(userId: string) {
  return sql`
    SELECT id, user_high AS fid
    FROM friends_friendships
    WHERE user_low = ${userId} AND deleted_at IS NULL
  `;
}

function targetHigh(userId: string) {
  return sql`
    SELECT id, user_low AS fid
    FROM friends_friendships
    WHERE user_high = ${userId} AND deleted_at IS NULL
  `;
}

function viewerLow(viewerId: string) {
  return sql`
    SELECT user_high AS fid
    FROM friends_friendships
    WHERE user_low = ${viewerId} AND deleted_at IS NULL
    GROUP BY user_high
  `;
}

function viewerHigh(viewerId: string) {
  return sql`
    SELECT user_low AS fid
    FROM friends_friendships
    WHERE user_high = ${viewerId} AND deleted_at IS NULL
    GROUP BY user_low
  `;
}

function outgoingIds(viewerId: string) {
  return sql`
    SELECT to_user_id AS fid
    FROM friends_requests
    WHERE from_user_id = ${viewerId}
      AND status = 'pending'
      AND deleted_at IS NULL
    GROUP BY to_user_id
  `;
}

function incomingIds(viewerId: string) {
  return sql`
    SELECT from_user_id AS fid
    FROM friends_requests
    WHERE to_user_id = ${viewerId}
      AND status = 'pending'
      AND deleted_at IS NULL
    GROUP BY from_user_id
  `;
}

function blockedOut(viewerId: string) {
  return sql`
    SELECT blocked_id AS fid
    FROM friends_blocks
    WHERE blocker_id = ${viewerId} AND deleted_at IS NULL
    GROUP BY blocked_id
  `;
}

function blockedIn(viewerId: string) {
  return sql`
    SELECT blocker_id AS fid
    FROM friends_blocks
    WHERE blocked_id = ${viewerId} AND deleted_at IS NULL
    GROUP BY blocker_id
  `;
}

function friendListSql(userId: string, viewerId: string) {
  return sql`
    WITH target_low AS (${targetLow(userId)}),
      target_high AS (${targetHigh(userId)}),
      target_friends AS (
        SELECT id, fid FROM target_low
        UNION ALL
        SELECT id, fid FROM target_high
      ),
      viewer_low AS (${viewerLow(viewerId)}),
      viewer_high AS (${viewerHigh(viewerId)}),
      outgoing AS (${outgoingIds(viewerId)}),
      incoming AS (${incomingIds(viewerId)}),
      blocked_out AS (${blockedOut(viewerId)}),
      blocked_in AS (${blockedIn(viewerId)})
    SELECT tf.fid, p.username, p.avatar_config,
      CASE
        WHEN tf.fid = ${viewerId} THEN 'self'
        WHEN vl.fid IS NOT NULL THEN 'friend'
        WHEN vh.fid IS NOT NULL THEN 'friend'
        WHEN og.fid IS NOT NULL THEN 'outgoing'
        WHEN ic.fid IS NOT NULL THEN 'incoming'
        ELSE 'none'
      END AS relation
    FROM target_friends AS tf
    INNER JOIN profile AS p ON p.id = tf.fid AND p.deleted_at IS NULL
    LEFT JOIN viewer_low AS vl ON vl.fid = tf.fid
    LEFT JOIN viewer_high AS vh ON vh.fid = tf.fid
    LEFT JOIN outgoing AS og ON og.fid = tf.fid
    LEFT JOIN incoming AS ic ON ic.fid = tf.fid
    LEFT JOIN blocked_out AS bo ON bo.fid = p.id
    LEFT JOIN blocked_in AS bi ON bi.fid = p.id
    WHERE bo.fid IS NULL AND bi.fid IS NULL
    ORDER BY p.username_norm ASC, p.id ASC, tf.id ASC,
      vl.fid ASC, vh.fid ASC, og.fid ASC, ic.fid ASC,
      bo.fid ASC, bi.fid ASC
    LIMIT ${USER_FRIENDS_LIST_LIMIT}
  `;
}

function mapFriendEntries(
  rows: readonly Record<string, unknown>[]
): UserFriendEntry[] {
  return rows
    .filter((row) => row['fid'] !== '__scope__')
    .map((row) => {
      const relation = friendRelation(row['relation']);
      return {
        userId: String(row['fid'] ?? ''),
        username: writtenText('username', row['username']),
        avatarConfig: row['avatar_config'] ?? null,
        isMutual: relation === 'friend',
        relation,
        liveSpaceId: null,
        liveSpaceTitle: null,
      };
    });
}

function friendListRows(db: QueryDb, userId: string, viewerId: string) {
  return db.query(friendListSql(userId, viewerId));
}

export const userFriendsListRunner = implementQuery(userFriendsList, {
  singleStatement: true,
  authorize: authorizeReadAccess,
  async run({ db, env }, { userId }) {
    const viewerId = env.actorId;
    const nowMs = env.now().getTime();
    if (viewerId === userId) {
      const decide = await scopedDeciderForActor(db, {
        identity: env,
        nowMs,
        clientAtMs: nowMs,
      });
      const can = makeAccessChecker(decide, {
        relation: 'self',
        friendInCommon: false,
      });
      if (!can(PERMISSION.profileViewFriends)) {
        return { restricted: true, total: 0, friends: [] };
      }
      const friends = mapFriendEntries(
        await friendListRows(db, userId, viewerId)
      );
      return { restricted: false, total: friends.length, friends };
    }
    const [rows, decide] = await Promise.all([
      db.query(otherFriendListWithScopeSql(userId, viewerId)),
      scopedDeciderForActor(db, {
        identity: env,
        nowMs,
        clientAtMs: nowMs,
      }),
    ]);
    const person = parseFriendsScopeRow(rows);
    const can = makeAccessChecker(decide, person);
    if (!can(PERMISSION.profileViewFriends)) {
      return { restricted: true, total: 0, friends: [] };
    }
    const friends = mapFriendEntries(rows);
    return { restricted: false, total: friends.length, friends };
  },
});
