import { writtenText } from '@libs/moderation-shared-ts/user-written';
import {
  type PersonScope,
  readPersonScope,
} from '@libs/permissions-shared-ts/access-scope';
import { scopedDeciderForActor } from '@libs/permissions-shared-ts/decide-for-actor';
import {
  type AppGrantKey,
  PERMISSION,
} from '@libs/permissions-shared-ts/permission-catalog';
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

async function attachReactions(
  db: QueryDb,
  viewerId: string,
  items: readonly ActivityFeedItem[]
): Promise<ActivityFeedItem[]> {
  if (items.length === 0) return [];
  const keys = items.map((item) => item.targetKey);
  const rows = await db.query(sql`
    SELECT target_key, user_id, emoji FROM profile_activity_reactions
    WHERE target_key IN (${join(keys)}) AND deleted_at IS NULL
  `);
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

function lowFriendEdge(userId: string) {
  return sql`
    SELECT f.id, f.created_at, f.user_high AS friend_id, p.username AS friend_username
    FROM friends_friendships AS f
    LEFT JOIN profile AS p ON p.id = f.user_high
    WHERE f.user_low = ${userId} AND f.deleted_at IS NULL
  `;
}

function highFriendEdge(userId: string) {
  return sql`
    SELECT f.id, f.created_at, f.user_low AS friend_id, p.username AS friend_username
    FROM friends_friendships AS f
    LEFT JOIN profile AS p ON p.id = f.user_low
    WHERE f.user_high = ${userId} AND f.deleted_at IS NULL
  `;
}

function feedFriendActivity(userId: string) {
  return sql`, recent_friend_rows AS (
    ${lowFriendEdge(userId)}
    UNION ALL
    ${highFriendEdge(userId)}
    ORDER BY created_at DESC, id ASC, friend_id ASC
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
    SELECT 'match', 'match', id, created_at, NULL, NULL, NULL, NULL, NULL,
      outcome, white_id, black_id, red_id, blue_id
    FROM match_activity`;
}

function activityFeedSql(userId: string, flags: ActivityFlags) {
  const lessons = userLessonsSql(userId);
  const puzzles = userPuzzlesSql(userId);
  if (flags.canMatches) {
    return sql`
      WITH core_activity AS (${feedCoreSql(userId, flags)}),
        lesson_activity AS (${lessons}),
        puzzle_activity AS (${puzzles}),
        match_activity AS (${userMatchesSql(userId)})
      SELECT 'core' AS activity_source, src, id, created_at, related_id, related_name,
        NULL AS game_id, NULL AS lesson_id, NULL AS title,
        NULL AS outcome, NULL AS white_id, NULL AS black_id, NULL AS red_id, NULL AS blue_id
      FROM core_activity
      UNION ALL
      SELECT 'lesson', 'lesson', id, created_at, NULL, NULL, game_id, lesson_id, NULL,
        NULL, NULL, NULL, NULL, NULL
      FROM lesson_activity
      UNION ALL
      SELECT 'puzzle', src, id, created_at, NULL, NULL, game_id, NULL, title,
        NULL, NULL, NULL, NULL, NULL
      FROM puzzle_activity
      ${matchActivityRows()}
    `;
  }
  return sql`
    WITH core_activity AS (${feedCoreSql(userId, flags)}),
      lesson_activity AS (${lessons}),
      puzzle_activity AS (${puzzles})
    SELECT 'core' AS activity_source, src, id, created_at, related_id, related_name,
      NULL AS game_id, NULL AS lesson_id, NULL AS title,
      NULL AS outcome, NULL AS white_id, NULL AS black_id, NULL AS red_id, NULL AS blue_id
    FROM core_activity
    UNION ALL
    SELECT 'lesson', 'lesson', id, created_at, NULL, NULL, game_id, lesson_id, NULL,
      NULL, NULL, NULL, NULL, NULL
    FROM lesson_activity
    UNION ALL
    SELECT 'puzzle', src, id, created_at, NULL, NULL, game_id, NULL, title,
      NULL, NULL, NULL, NULL, NULL
    FROM puzzle_activity
  `;
}

async function fetchActivitySources(
  db: QueryDb,
  userId: string,
  flags: ActivityFlags
) {
  try {
    const rows = await db.query(activityFeedSql(userId, flags));
    return [
      rows.filter((row) => row['activity_source'] === 'core'),
      rows.filter((row) => row['activity_source'] === 'lesson'),
      rows.filter((row) => row['activity_source'] === 'puzzle'),
      rows.filter((row) => row['activity_source'] === 'match'),
    ] as const;
  } catch (err) {
    if (!isMissingRelation(err)) throw err;
    return Promise.all([
      db.query(coreSocialActivitySql(userId, flags)),
      rowsOrEmpty(db, userLessonsSql(userId)),
      rowsOrEmpty(db, userPuzzlesSql(userId)),
      flags.canMatches ? rowsOrEmpty(db, userMatchesSql(userId)) : [],
    ]);
  }
}

function compareDescIso(a: ActivityFeedItem, b: ActivityFeedItem): number {
  if (b.createdAt < a.createdAt) return -1;
  if (b.createdAt > a.createdAt) return 1;
  return 0;
}

async function activityAccess(
  ctx: Pick<QueryCtx, 'db' | 'env'>,
  userId: string
) {
  const nowMs = ctx.env.now().getTime();
  const [person, decide] = await Promise.all([
    readPersonScope(ctx.db, { viewerId: ctx.env.actorId, targetId: userId }),
    scopedDeciderForActor(ctx.db, {
      identity: ctx.env,
      nowMs,
      clientAtMs: nowMs,
    }),
  ]);
  const can = (key: AppGrantKey, sections?: PersonScope['sections']) =>
    decide(key, {
      person: { ...person, sections: { ...person.sections, ...sections } },
    }).allowed;
  return { can };
}

export const userActivityFeedRunner = implementQuery(userActivityFeed, {
  async run({ db, env }, { userId }) {
    const viewerId = env.actorId;
    const access = await activityAccess({ db, env }, userId);
    if (!access.can(PERMISSION.profileViewActivity)) {
      return { restricted: true, items: [] };
    }
    const [coreRows, lessons, puzzles, matches] = await fetchActivitySources(
      db,
      userId,
      {
        canMatches: access.can(PERMISSION.profileViewMatches),
        canFriends: access.can(PERMISSION.profileViewFriends),
        canPresence: access.can(PERMISSION.profileViewPresence),
      }
    );
    const combined = [
      ...mapCoreSocialToFeed(coreRows),
      ...mapMatchesToFeed(userId, matches),
      ...mapLessonsToFeed(lessons),
      ...mapPuzzlesToFeed(puzzles),
    ].sort(compareDescIso);
    const items = await attachReactions(
      db,
      viewerId,
      combined.slice(0, USER_ACTIVITY_FEED_LIMIT)
    );
    return { restricted: false, items };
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

function targetFriendArms(userId: string) {
  return sql`
    SELECT id, user_high AS fid
    FROM friends_friendships
    WHERE user_low = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT id, user_low AS fid
    FROM friends_friendships
    WHERE user_high = ${userId} AND deleted_at IS NULL
  `;
}

function friendIdSet(userId: string) {
  return sql`
    SELECT fid FROM (
      SELECT user_high AS fid FROM friends_friendships
      WHERE user_low = ${userId} AND deleted_at IS NULL
      UNION ALL
      SELECT user_low AS fid FROM friends_friendships
      WHERE user_high = ${userId} AND deleted_at IS NULL
    ) AS edges
    GROUP BY fid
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

function blockedIds(viewerId: string) {
  return sql`
    SELECT fid FROM (
      SELECT blocked_id AS fid FROM friends_blocks
      WHERE blocker_id = ${viewerId} AND deleted_at IS NULL
      UNION ALL
      SELECT blocker_id AS fid FROM friends_blocks
      WHERE blocked_id = ${viewerId} AND deleted_at IS NULL
    ) AS edges
    GROUP BY fid
  `;
}

function friendListSql(userId: string, viewerId: string) {
  return sql`
    WITH target_friends AS (
      ${targetFriendArms(userId)}
    ),
    viewer_friends AS (
      ${friendIdSet(viewerId)}
    ),
    outgoing AS (
      ${outgoingIds(viewerId)}
    ),
    incoming AS (
      ${incomingIds(viewerId)}
    ),
    blocked AS (
      ${blockedIds(viewerId)}
    )
    SELECT tf.fid, p.username, p.avatar_config,
      CASE
        WHEN tf.fid = ${viewerId} THEN 'self'
        WHEN vf.fid IS NOT NULL THEN 'friend'
        WHEN og.fid IS NOT NULL THEN 'outgoing'
        WHEN ic.fid IS NOT NULL THEN 'incoming'
        ELSE 'none'
      END AS relation
    FROM target_friends AS tf
    INNER JOIN profile AS p ON p.id = tf.fid AND p.deleted_at IS NULL
    LEFT JOIN viewer_friends AS vf ON vf.fid = tf.fid
    LEFT JOIN outgoing AS og ON og.fid = tf.fid
    LEFT JOIN incoming AS ic ON ic.fid = tf.fid
    LEFT JOIN blocked AS b ON b.fid = p.id
    WHERE b.fid IS NULL
    ORDER BY p.username_norm ASC, p.id ASC, tf.id ASC,
      vf.fid ASC, og.fid ASC, ic.fid ASC, b.fid ASC
    LIMIT ${USER_FRIENDS_LIST_LIMIT}
  `;
}

function friendListRows(db: QueryDb, userId: string, viewerId: string) {
  return db.query(friendListSql(userId, viewerId));
}

export const userFriendsListRunner = implementQuery(userFriendsList, {
  async run({ db, env }, { userId }) {
    const viewerId = env.actorId;
    const access = await activityAccess({ db, env }, userId);
    if (!access.can(PERMISSION.profileViewFriends)) {
      return { restricted: true, total: 0, friends: [] };
    }
    const friendRows = await friendListRows(db, userId, viewerId);
    const friends: UserFriendEntry[] = friendRows.map((row) => {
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
    return { restricted: false, total: friends.length, friends };
  },
});
