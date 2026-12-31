import sql, { join, type Sql } from '@platform/sql-shared/sql';
import { wireInstant } from '@platform/sync-engine-results-shared/result-values';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { writtenText } from '@product/moderation-shared/user-written';
import {
  type PersonScope,
  readPersonScope,
} from '@product/permissions-shared/access-scope';
import {
  mightAllowDefaultGrant,
  type ScopedDecider,
  scopedDeciderForActor,
} from '@product/permissions-shared/decide-for-actor';
import {
  type AppGrantKey,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import {
  hasCachedAccess,
  readAccess,
} from '@product/permissions-shared/read-access';
import {
  type ActivityFeedItem,
  USER_ACTIVITY_FEED_LIMIT,
  USER_FRIENDS_LIST_LIMIT,
  type UserFriendEntry,
  userActivityFeed,
  userFriendsList,
} from '@product/profile-shared/social-result-queries';
import type { ReactionEmoji } from '@product/profile-shared/social-types';
import { isMissingRelation, rowsOrEmpty } from './missing-relation';
import {
  type ActivityFlags,
  activityFeedSql,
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
  otherCoreActivitySql,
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
  const winners = outcome.split(',');
  return (['white', 'black', 'red', 'blue'] as const).some(
    (side) => winners.includes(side) && row[`${side}_id`] === userId
  )
    ? 'won'
    : 'lost';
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
  flags: ActivityFlags,
  core: Sql<unknown>
): Promise<ActivitySourcesResult> {
  const [coreRows, lessons, puzzles, matches] = await Promise.all([
    db.query(core),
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
    return fetchActivitySourcesFallback(
      db,
      userId,
      flags,
      coreSocialActivitySql(userId, flags)
    );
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

const SELF_PERSON_SCOPE: PersonScope = {
  relation: 'self',
  friendInCommon: false,
};

const ALL_ACTIVITY_FLAGS: ActivityFlags = {
  canMatches: true,
  canFriends: true,
  canPresence: true,
};

async function readWithSelfDecider<T>(
  ctx: Pick<QueryCtx, 'db' | 'env'>,
  key: AppGrantKey,
  read: () => Promise<T>
) {
  const nowMs = ctx.env.now().getTime();
  const speculate = mightAllowDefaultGrant({
    identity: ctx.env,
    key,
    nowMs,
    scope: { person: SELF_PERSON_SCOPE },
  });
  const [value, decide] = await Promise.all([
    speculate ? read() : Promise.resolve(null),
    scopedDeciderForActor(ctx.db, {
      identity: ctx.env,
      nowMs,
      clientAtMs: nowMs,
    }),
  ]);
  return { value, can: makeAccessChecker(decide, SELF_PERSON_SCOPE) };
}

function filterActivitySources(
  sources: ActivitySourcesResult,
  flags: ActivityFlags
): ActivitySourcesResult {
  return {
    ...sources,
    coreRows: sources.coreRows.filter((row) => {
      const src = row['src'];
      if (src === 'friendship' && !flags.canFriends) return false;
      return (src !== 'space' && src !== 'space_joined') || flags.canPresence;
    }),
    matches: flags.canMatches ? sources.matches : [],
  };
}

async function runSelfActivityFeed(
  ctx: Pick<QueryCtx, 'db' | 'env'>,
  userId: string
) {
  const { value: rawSources, can } = await readWithSelfDecider(
    ctx,
    PERMISSION.profileViewActivity,
    () => fetchActivitySources(ctx.db, userId, ALL_ACTIVITY_FLAGS)
  );
  if (!can(PERMISSION.profileViewActivity)) {
    return { restricted: true, items: [] };
  }
  const flags: ActivityFlags = {
    canMatches: can(PERMISSION.profileViewMatches),
    canFriends: can(PERMISSION.profileViewFriends),
    canPresence: can(PERMISSION.profileViewPresence),
  };
  const sources =
    rawSources !== null
      ? filterActivitySources(rawSources, flags)
      : await fetchActivitySources(ctx.db, userId, flags);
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
    : filterActivitySources(
        await fetchActivitySourcesFallback(
          ctx.db,
          userId,
          flags,
          otherCoreActivitySql(viewerId, userId)
        ),
        flags
      );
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
      const { value: speculativeRows, can } = await readWithSelfDecider(
        { db, env },
        PERMISSION.profileViewFriends,
        () => friendListRows(db, userId, viewerId)
      );
      if (!can(PERMISSION.profileViewFriends)) {
        return { restricted: true, total: 0, friends: [] };
      }
      const rows =
        speculativeRows ?? (await friendListRows(db, userId, viewerId));
      const friends = mapFriendEntries(rows);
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
