import { requestReadSharing } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import {
  wireCount,
  wireInstant,
} from '@platform/sync-engine-results-shared/result-values';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@platform/sync-engine-shared/queries-types';
import { writtenText } from '@product/moderation-shared/user-written';
import { accountAccessIdentity } from '@product/permissions-shared/access-facts';
import type { PersonScope } from '@product/permissions-shared/access-scope';
import { decideGrantsForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  hasCachedAccess,
  readAccess,
} from '@product/permissions-shared/read-access';
import { effectiveProfileAppearance } from '@product/profile-shared/profile-appearance';
import {
  type UserProfileViewResult,
  userProfileView,
} from '@product/profile-shared/social-result-queries';
import {
  formatVisibleLocation,
  type PlayStyle,
  type SocialPrivacySettings,
} from '@product/profile-shared/social-types';
import {
  mhFinishedPred,
  mhOutcomeSql,
  mhWinnersOrNullSql,
} from './match-history-sql-compat';
import { isMissingRelation, rowsOrEmpty } from './missing-relation';
import { privacyFromRow } from './social-privacy-db';

type QueryDb = QueryCtx['db'];

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function asPlayStyle(raw: unknown): PlayStyle | null {
  if (
    raw === 'casual' ||
    raw === 'competitive' ||
    raw === 'social' ||
    raw === 'learner'
  ) {
    return raw;
  }
  return null;
}

function profileRowCte(userId: string) {
  return sql`profile_row AS (
      SELECT p.username, p.created_at,
        d.city, d.region, d.country, d.play_style, d.show_badge, d.profile_pet,
        ps.account_private, ps.profile_visibility, ps.location_visibility,
        ps.activity_visibility, ps.friends_visibility, ps.matches_visibility,
        ps.stats_visibility, ps.presence_visibility, ps.friend_requests_policy,
        ps.space_invites_policy, ps.discoverable_in_search, ps.discoverable_in_recommendations
      FROM (SELECT 1 AS anchor) AS anchor
      LEFT JOIN profile AS p ON p.id = ${userId} AND p.deleted_at IS NULL
      LEFT JOIN profile_details AS d ON d.owner_id = ${userId} AND d.deleted_at IS NULL
      LEFT JOIN profile_privacy_settings AS ps ON ps.owner_id = ${userId} AND ps.deleted_at IS NULL
    )`;
}

function ownFriendTotalCte(userId: string) {
  return sql`
    friend_total AS (
      SELECT COUNT(*) AS cnt
      FROM (
        SELECT id FROM friends_friendships
        WHERE user_low = ${userId} AND deleted_at IS NULL
        UNION ALL
        SELECT id FROM friends_friendships
        WHERE user_high = ${userId} AND deleted_at IS NULL
      ) AS user_friends
    )`;
}

function pairOf(a: string, b: string): readonly [string, string] {
  return a < b ? [a, b] : [b, a];
}

function flagOf(value: unknown): boolean {
  return value === true || value === 1;
}

function blockedAndFriendCtes(viewerId: string, userId: string) {
  const [low, high] = pairOf(viewerId, userId);
  return sql`
    blocked_fact AS (
      SELECT MIN(1) AS is_blocked FROM (
        SELECT 1 AS marker FROM friends_blocks
        WHERE deleted_at IS NULL
          AND blocker_id = ${viewerId} AND blocked_id = ${userId}
        UNION ALL
        SELECT 1 AS marker FROM friends_blocks
        WHERE deleted_at IS NULL
          AND blocker_id = ${userId} AND blocked_id = ${viewerId}
      ) AS blocked_hits
    ),
    friend_fact AS (
      SELECT MIN(1) AS is_friend
      FROM friends_friendships
      WHERE user_low = ${low} AND user_high = ${high} AND deleted_at IS NULL
    )`;
}

function friendAndMutualTotalsCtes(viewerId: string, userId: string) {
  return sql`
    viewer_friends AS (
      SELECT user_high AS fid
      FROM friends_friendships
      WHERE user_low = ${viewerId} AND deleted_at IS NULL
      UNION ALL
      SELECT user_low AS fid
      FROM friends_friendships
      WHERE user_high = ${viewerId} AND deleted_at IS NULL
    ),
    target_friends AS (
      SELECT id, user_high AS fid
      FROM friends_friendships
      WHERE user_low = ${userId} AND deleted_at IS NULL
      UNION ALL
      SELECT id, user_low AS fid
      FROM friends_friendships
      WHERE user_high = ${userId} AND deleted_at IS NULL
    ),
    friend_total AS (
      SELECT COUNT(*) AS cnt FROM target_friends
    ),
    mutual_total AS (
      SELECT COUNT(*) AS mutual_count
      FROM viewer_friends AS v
      INNER JOIN target_friends AS t ON v.fid = t.fid
    )`;
}

function compactUserGamesArms(userId: string) {
  const outcomeExpr = sql`COALESCE(${mhWinnersOrNullSql()}, ${mhOutcomeSql()})`;
  return sql`
      UNION
      SELECT mh.id, ${outcomeExpr} AS outcome, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id
      FROM match_history AS mh
      LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 AND es_r.deleted_at IS NULL
      LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3 AND es_b.deleted_at IS NULL
      WHERE mh.white_id = ${userId} AND ${mhFinishedPred()} AND NOT EXISTS (SELECT 1 FROM chess_multiplayer_games AS cmg WHERE cmg.id = mh.id)
      UNION
      SELECT mh.id, ${outcomeExpr} AS outcome, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id
      FROM match_history AS mh
      LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 AND es_r.deleted_at IS NULL
      LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3 AND es_b.deleted_at IS NULL
      WHERE mh.black_id = ${userId} AND ${mhFinishedPred()} AND NOT EXISTS (SELECT 1 FROM chess_multiplayer_games AS cmg WHERE cmg.id = mh.id)
      UNION
      SELECT mh.id, ${outcomeExpr} AS outcome, mh.white_id, mh.black_id, es_r.owner_id AS red_id, es_b.owner_id AS blue_id
      FROM match_history_extra_seats AS es
      INNER JOIN match_history AS mh ON mh.id = es.match_id
      LEFT JOIN match_history_extra_seats AS es_r ON es_r.match_id = mh.id AND es_r.seat = 2 AND es_r.deleted_at IS NULL
      LEFT JOIN match_history_extra_seats AS es_b ON es_b.match_id = mh.id AND es_b.seat = 3 AND es_b.deleted_at IS NULL
      WHERE es.owner_id = ${userId} AND es.deleted_at IS NULL AND ${mhFinishedPred()} AND NOT EXISTS (SELECT 1 FROM chess_multiplayer_games AS cmg WHERE cmg.id = mh.id)`;
}

function userGamesCte(userId: string, includeCompact = true) {
  return sql`
    user_games AS (
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games
      WHERE white_id = ${userId} AND outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games
      WHERE black_id = ${userId} AND outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games
      WHERE red_id = ${userId} AND outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id
      FROM chess_multiplayer_games
      WHERE blue_id = ${userId} AND outcome IN ('white', 'black', 'red', 'blue', 'draw') AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions
      WHERE white_id = ${userId} AND outcome <> 'unscored' AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions
      WHERE black_id = ${userId} AND outcome <> 'unscored' AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions
      WHERE red_id = ${userId} AND outcome <> 'unscored' AND deleted_at IS NULL
      UNION
      SELECT id, COALESCE(winners, outcome) AS outcome, white_id, black_id, red_id, blue_id
      FROM game_finished_sessions
      WHERE blue_id = ${userId} AND outcome <> 'unscored' AND deleted_at IS NULL
      ${includeCompact ? compactUserGamesArms(userId) : sql``}
    )`;
}

function matchTotalSql(userId: string) {
  return sql`
    match_total AS (
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN (outcome LIKE '%white%' AND white_id = ${userId})
          OR (outcome LIKE '%black%' AND black_id = ${userId})
          OR (outcome LIKE '%red%' AND red_id = ${userId})
          OR (outcome LIKE '%blue%' AND blue_id = ${userId}) THEN 1 ELSE 0 END) AS wins
      FROM user_games
    )`;
}

function selfProfileSql(userId: string, includeMatches: boolean) {
  if (!includeMatches) {
    return sql`
      WITH ${profileRowCte(userId)}, ${ownFriendTotalCte(userId)}
      SELECT profile_row.*, friend_total.cnt
      FROM profile_row AS profile_row
      CROSS JOIN friend_total AS friend_total
    `;
  }
  return sql`
    WITH ${profileRowCte(userId)}, ${ownFriendTotalCte(userId)},
      ${userGamesCte(userId)}, ${matchTotalSql(userId)}
    SELECT profile_row.*, friend_total.cnt, match_total.total, match_total.wins
    FROM profile_row AS profile_row
    CROSS JOIN friend_total AS friend_total
    CROSS JOIN match_total AS match_total
  `;
}

function otherProfileSql(
  viewerId: string,
  userId: string,
  includeMatches: boolean
) {
  if (!includeMatches) {
    return sql`
      WITH ${profileRowCte(userId)},
        ${friendAndMutualTotalsCtes(viewerId, userId)},
        ${blockedAndFriendCtes(viewerId, userId)}
      SELECT profile_row.*, friend_total.cnt, mutual_total.mutual_count,
        blocked_fact.is_blocked, friend_fact.is_friend
      FROM profile_row AS profile_row
      CROSS JOIN friend_total AS friend_total
      CROSS JOIN mutual_total AS mutual_total
      CROSS JOIN blocked_fact AS blocked_fact
      CROSS JOIN friend_fact AS friend_fact
    `;
  }
  return sql`
    WITH ${profileRowCte(userId)},
      ${friendAndMutualTotalsCtes(viewerId, userId)},
      ${blockedAndFriendCtes(viewerId, userId)},
      ${userGamesCte(userId)}, ${matchTotalSql(userId)}
    SELECT profile_row.*, friend_total.cnt, mutual_total.mutual_count,
      blocked_fact.is_blocked, friend_fact.is_friend,
      match_total.total, match_total.wins
    FROM profile_row AS profile_row
    CROSS JOIN friend_total AS friend_total
    CROSS JOIN mutual_total AS mutual_total
    CROSS JOIN blocked_fact AS blocked_fact
    CROSS JOIN friend_fact AS friend_fact
    CROSS JOIN match_total AS match_total
  `;
}

function profileViewStatement(
  viewerId: string,
  userId: string,
  includeMatches: boolean
) {
  if (viewerId === userId) return selfProfileSql(userId, includeMatches);
  return otherProfileSql(viewerId, userId, includeMatches);
}

function readMatchCounts(row: Record<string, unknown> | undefined) {
  return {
    matchesCount: wireCount(row?.['total'] ?? 0),
    winsCount: wireCount(row?.['wins'] ?? 0),
  };
}

async function loadMatchCounts(db: QueryDb, userId: string) {
  const countsFor = (
    includeCompact: boolean
  ) => sql`WITH ${userGamesCte(userId, includeCompact)}
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN (outcome LIKE '%white%' AND white_id = ${userId})
          OR (outcome LIKE '%black%' AND black_id = ${userId})
          OR (outcome LIKE '%red%' AND red_id = ${userId})
          OR (outcome LIKE '%blue%' AND blue_id = ${userId}) THEN 1 ELSE 0 END) AS wins
      FROM user_games`;
  try {
    const [row] = await db.query(countsFor(true));
    return readMatchCounts(row);
  } catch (err) {
    if (!isMissingRelation(err)) throw err;
    const [row] = await rowsOrEmpty(db, countsFor(false));
    return readMatchCounts(row);
  }
}

const FINISHED_OUTCOMES = new Set<unknown>([
  'white',
  'black',
  'red',
  'blue',
  'draw',
]);

function isActiveRow(row: Record<string, unknown>): boolean {
  return row['deleted_at'] === null || row['deleted_at'] === undefined;
}

function wonByUser(row: Record<string, unknown>, userId: string): boolean {
  const winners = String(row['winners'] ?? row['outcome']).split(',');
  return (['white', 'black', 'red', 'blue'] as const).some(
    (side) => winners.includes(side) && row[`${side}_id`] === userId
  );
}

const SHARED_PROFILE_KEYS = ['username', 'created_at'] as const;
const SHARED_DETAILS_KEYS = [
  'show_badge',
  'profile_pet',
  'city',
  'region',
  'country',
  'play_style',
] as const;
const SHARED_PRIVACY_KEYS = [
  'account_private',
  'profile_visibility',
  'location_visibility',
  'activity_visibility',
  'friends_visibility',
  'matches_visibility',
  'stats_visibility',
  'presence_visibility',
  'friend_requests_policy',
  'space_invites_policy',
  'discoverable_in_search',
  'discoverable_in_recommendations',
] as const;

function copyFieldsOrNull(
  target: Record<string, unknown>,
  source: Record<string, unknown> | undefined,
  keys: readonly string[]
): void {
  for (const key of keys) {
    target[key] = source?.[key] ?? null;
  }
}

function buildSharedSelfRow(args: {
  readonly profile: Record<string, unknown> | undefined;
  readonly details: Record<string, unknown> | undefined;
  readonly privacy: Record<string, unknown> | undefined;
  readonly friendsCount: number;
}): Record<string, unknown> {
  const row: Record<string, unknown> = { cnt: args.friendsCount };
  copyFieldsOrNull(row, args.profile, SHARED_PROFILE_KEYS);
  copyFieldsOrNull(row, args.details, SHARED_DETAILS_KEYS);
  copyFieldsOrNull(row, args.privacy, SHARED_PRIVACY_KEYS);
  return row;
}

function countFinishedMatches(
  games: readonly Record<string, unknown>[],
  userId: string
): { readonly matchesCount: number; readonly winsCount: number } {
  let matchesCount = 0;
  let winsCount = 0;
  for (const game of games) {
    if (!isActiveRow(game) || !FINISHED_OUTCOMES.has(game['outcome'])) continue;
    matchesCount += 1;
    if (wonByUser(game, userId)) winsCount += 1;
  }
  return { matchesCount, winsCount };
}

function sharedKeptSlot(db: QueryDb, userId: string) {
  const raw = requestReadSharing.getRows(
    db,
    'game_finished_sessions',
    `game_finished_sessions:${userId}`
  );
  if (raw !== undefined) return { isRaw: true, slot: raw };
  return {
    isRaw: false,
    slot: requestReadSharing.getRows(
      db,
      'game_finished_sessions',
      `game_finished_sessions_summary:${userId}`
    ),
  };
}

function combinedMatchCounts(
  matched: readonly Record<string, unknown>[],
  kept: readonly Record<string, unknown>[],
  isRaw: boolean,
  userId: string
) {
  const base = countFinishedMatches(matched, userId);
  if (isRaw) {
    const extra = countFinishedMatches(kept, userId);
    return {
      matchesCount: base.matchesCount + extra.matchesCount,
      winsCount: base.winsCount + extra.winsCount,
    };
  }
  const summary = kept.find((row) => row['k'] === 's');
  return {
    matchesCount: base.matchesCount + Number(summary?.['n'] ?? 0),
    winsCount: base.winsCount + Number(summary?.['w'] ?? 0),
  };
}

async function loadSharedSelfProfileViewRow(db: QueryDb, userId: string) {
  const keptEntry = sharedKeptSlot(db, userId);
  const slots = [
    requestReadSharing.getRows(db, 'profile', `own_profile:${userId}`),
    requestReadSharing.getRows(
      db,
      'profile_details',
      `own_profile_details:${userId}`
    ),
    requestReadSharing.getRows(db, 'access', `own_privacy_settings:${userId}`),
    requestReadSharing.getRows(
      db,
      'friends_friendships',
      `friendships_bundle:${userId}`
    ),
    requestReadSharing.getRows(
      db,
      'chess_multiplayer_games',
      `chess_multiplayer_games:${userId}`
    ),
    keptEntry.slot,
  ] as const;
  if (slots.some((slot) => slot === undefined)) return undefined;
  const resolved = await Promise.all(
    slots.map((slot) => slot ?? Promise.resolve([]))
  );
  if (resolved.some((rows) => rows.length > DEFAULT_QUERY_LIMIT)) {
    return undefined;
  }
  const [profiles, details, privacies, friendships, matched, kept] = resolved;
  const friendsCount = (friendships ?? []).filter(
    (row) => row['row_kind'] === 'friendship' && isActiveRow(row)
  ).length;
  return {
    row: buildSharedSelfRow({
      profile: (profiles ?? []).find(isActiveRow),
      details: (details ?? []).find(isActiveRow),
      privacy: (privacies ?? []).find(isActiveRow),
      friendsCount,
    }),
    matchCounts: combinedMatchCounts(
      matched ?? [],
      kept ?? [],
      keptEntry.isRaw,
      userId
    ),
  };
}

async function loadProfileViewRow(
  db: QueryDb,
  viewerId: string,
  userId: string
) {
  if (viewerId === userId) {
    const shared = await loadSharedSelfProfileViewRow(db, userId);
    if (shared !== undefined) return shared;
  }
  try {
    const [row] = await db.query(profileViewStatement(viewerId, userId, true));
    return { row, matchCounts: readMatchCounts(row) };
  } catch (err) {
    if (!isMissingRelation(err)) throw err;
    const [row] = await db.query(profileViewStatement(viewerId, userId, false));
    return { row, matchCounts: await loadMatchCounts(db, userId) };
  }
}

const PROFILE_FLAG_KEYS = [
  PERMISSION.profileView,
  PERMISSION.profileViewActivity,
  PERMISSION.profileViewFriends,
  PERMISSION.profileViewMatches,
  PERMISSION.profileViewStats,
  PERMISSION.profileViewPresence,
  PERMISSION.friendsSendRequest,
  PERMISSION.spacesInviteUser,
] as const;

type ProfileFlags = {
  readonly canViewProfile: boolean;
  readonly canViewActivity: boolean;
  readonly canViewFriends: boolean;
  readonly canViewMatches: boolean;
  readonly canViewStats: boolean;
  readonly canViewPresence: boolean;
  readonly canSendFriendRequest: boolean;
  readonly canInviteToSpace: boolean;
};

async function decideProfileFlags(
  ctx: Pick<QueryCtx, 'db' | 'env'>,
  person: PersonScope
): Promise<ProfileFlags> {
  const nowMs = ctx.env.now().getTime();
  const allowed: ReadonlySet<string> = new Set(
    await decideGrantsForActor(ctx.db, {
      identity: ctx.env,
      keys: PROFILE_FLAG_KEYS,
      nowMs,
      clientAtMs: nowMs,
      scope: { person },
    })
  );
  return {
    canViewProfile: allowed.has(PERMISSION.profileView),
    canViewActivity: allowed.has(PERMISSION.profileViewActivity),
    canViewFriends: allowed.has(PERMISSION.profileViewFriends),
    canViewMatches: allowed.has(PERMISSION.profileViewMatches),
    canViewStats: allowed.has(PERMISSION.profileViewStats),
    canViewPresence: allowed.has(PERMISSION.profileViewPresence),
    canSendFriendRequest: allowed.has(PERMISSION.friendsSendRequest),
    canInviteToSpace: allowed.has(PERMISSION.spacesInviteUser),
  };
}

type PublicProfileFields = {
  readonly playStyle: PlayStyle | null;
};

function extractPublicDetails(
  canViewProfile: boolean,
  det: Record<string, unknown> | undefined
): PublicProfileFields {
  if (!canViewProfile) return { playStyle: null };
  return {
    playStyle: asPlayStyle(det?.['play_style']),
  };
}

function computeDistanceAndLocation(args: {
  readonly canViewProfile: boolean;
  readonly relation: 'self' | 'friend' | 'other';
  readonly privacy: SocialPrivacySettings;
  readonly row: Record<string, unknown> | undefined;
}) {
  if (!args.canViewProfile) return { locationLabel: null, distanceKm: null };
  const locVis =
    args.relation === 'self' ? 'city' : args.privacy.locationVisibility;
  const locationLabel = formatVisibleLocation(
    {
      city: strOrNull(args.row?.['city']),
      region: strOrNull(args.row?.['region']),
      country: strOrNull(args.row?.['country']),
    },
    locVis
  );
  return {
    locationLabel: writtenText('placeName', locationLabel),
    distanceKm: null,
  };
}

function buildProfileView(args: {
  readonly userId: string;
  readonly relation: 'self' | 'friend' | 'other';
  readonly blocked: boolean;
  readonly flags: ProfileFlags;
  readonly privacy: SocialPrivacySettings;
  readonly row: Record<string, unknown> | undefined;
  readonly counts: {
    readonly friendsCount: number;
    readonly matchesCount: number;
    readonly winsCount: number;
  };
  readonly mutual: number;
}): UserProfileViewResult {
  const { flags } = args;
  const pub = extractPublicDetails(flags.canViewProfile, args.row);
  const loc = computeDistanceAndLocation({
    canViewProfile: flags.canViewProfile,
    relation: args.relation,
    privacy: args.privacy,
    row: args.row,
  });
  const createdAt = args.blocked ? null : args.row?.['created_at'];
  return {
    userId: args.userId,
    username: args.blocked
      ? null
      : writtenText('username', args.row?.['username']),
    ...pub,
    ...loc,
    joinedAt:
      createdAt !== null && createdAt !== undefined
        ? wireInstant(createdAt)
        : null,
    friendsCount: flags.canViewFriends ? args.counts.friendsCount : null,
    mutualFriendsCount: args.blocked ? 0 : args.mutual,
    matchesCount:
      flags.canViewMatches || flags.canViewStats
        ? args.counts.matchesCount
        : null,
    winsCount: flags.canViewStats ? args.counts.winsCount : null,
    isPrivateAccount: args.privacy.accountPrivate,
    ...flags,
  };
}

function personScopeFromProfileRow(
  viewerId: string,
  userId: string,
  row: Record<string, unknown> | undefined,
  privacy: SocialPrivacySettings
): PersonScope {
  const isSelf = viewerId === userId;
  const relation: PersonScope['relation'] = isSelf
    ? 'self'
    : flagOf(row?.['is_blocked'])
      ? 'blocked'
      : flagOf(row?.['is_friend'])
        ? 'friend'
        : 'other';
  return {
    relation,
    friendInCommon: isSelf ? false : wireCount(row?.['mutual_count'] ?? 0) > 0,
    accountPrivate: privacy.accountPrivate,
    friendRequestsFrom: privacy.friendRequestsPolicy,
    spaceInvitesFrom: privacy.spaceInvitesPolicy,
    sections: {
      profile: privacy.profileVisibility,
      activity: privacy.activityVisibility,
      friends: privacy.friendsVisibility,
      matches: privacy.matchesVisibility,
      stats: privacy.statsVisibility,
      presence: privacy.presenceVisibility,
    },
  };
}

export const userProfileViewRunner = implementQuery(userProfileView, {
  singleStatement: true,
  async authorize({ db, env }, { userId }) {
    if (env.actorId.length === 0) return false;
    const identities =
      userId === env.actorId ? [env] : [env, accountAccessIdentity(userId)];
    const nowMs = env.now().getTime();
    await Promise.all(
      identities
        .filter((identity) => !hasCachedAccess(db, identity))
        .map((identity) => readAccess(db, identity, nowMs))
    );
    return true;
  },
  async run({ db, env }, { userId }) {
    const viewerId = env.actorId;
    const { row, matchCounts } = await loadProfileViewRow(db, viewerId, userId);
    const privacy = privacyFromRow(row);
    const person = personScopeFromProfileRow(viewerId, userId, row, privacy);
    const flags = await decideProfileFlags({ db, env }, person);
    const profile = buildProfileView({
      userId,
      relation: person.relation === 'blocked' ? 'other' : person.relation,
      blocked: person.relation === 'blocked',
      flags,
      privacy,
      row,
      counts: { ...matchCounts, friendsCount: wireCount(row?.['cnt'] ?? 0) },
      mutual: wireCount(row?.['mutual_count'] ?? 0),
    });
    const appearance = await effectiveProfileAppearance(
      { db, env },
      userId,
      flags.canViewProfile && person.relation !== 'blocked' ? row : undefined
    );
    return { ...profile, ...appearance };
  },
});
