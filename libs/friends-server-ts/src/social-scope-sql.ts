import type {
  AudienceLevel,
  PersonScope,
} from '@libs/permissions-shared-ts/access-scope';
import { USER_FRIENDS_LIST_LIMIT } from '@libs/profile-shared-ts/social-result-queries';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import {
  userLessonsSql,
  userMatchesSql,
  userPuzzlesSql,
} from './social-activity-sql';

function pairOf(a: string, b: string): readonly [string, string] {
  return a < b ? [a, b] : [b, a];
}

function audienceOf(value: unknown): AudienceLevel {
  return value === 'friends' || value === 'nobody' ? value : 'everyone';
}

function friendRequestsOf(
  value: unknown
): NonNullable<PersonScope['friendRequestsFrom']> {
  return value === 'friends_of_friends' || value === 'nobody'
    ? value
    : 'everyone';
}

function flagSet(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

function personScopeCtes(viewerId: string, targetId: string): Sql<unknown> {
  const [low, high] = pairOf(viewerId, targetId);
  return sql`
    _ps_blocked_out AS (
      SELECT MIN(1) AS hit FROM friends_blocks
      WHERE deleted_at IS NULL
        AND blocker_id = ${viewerId} AND blocked_id = ${targetId}
    ),
    _ps_blocked_in AS (
      SELECT MIN(1) AS hit FROM friends_blocks
      WHERE deleted_at IS NULL
        AND blocker_id = ${targetId} AND blocked_id = ${viewerId}
    ),
    _ps_friend AS (
      SELECT MIN(1) AS hit FROM friends_friendships
      WHERE user_low = ${low} AND user_high = ${high} AND deleted_at IS NULL
    )
  `;
}

function compactCoreSocialSql(userId: string): Sql<unknown> {
  return sql`
    WITH friend_edges AS (
      SELECT id, created_at, user_high AS friend_id
      FROM friends_friendships
      WHERE user_low = ${userId} AND deleted_at IS NULL
      UNION ALL
      SELECT id, created_at, user_low AS friend_id
      FROM friends_friendships
      WHERE user_high = ${userId} AND deleted_at IS NULL
    ),
    recent_friend_rows AS (
      SELECT e.id, e.created_at, e.friend_id, p.username AS friend_username
      FROM friend_edges AS e
      LEFT JOIN profile AS p ON p.id = e.friend_id
      ORDER BY e.created_at DESC, e.id ASC, e.friend_id ASC, p.id ASC
      LIMIT 8
    ),
    hosted_spaces AS (
      SELECT id, title, created_at
      FROM spaces
      WHERE host_id = ${userId} AND deleted_at IS NULL
      ORDER BY created_at DESC, id ASC LIMIT 6
    ),
    joined_spaces AS (
      SELECT s.id, s.title, su.created_at
      FROM spaces_users AS su
      INNER JOIN spaces AS s ON s.id = su.space_id
      WHERE su.user_id = ${userId}
        AND su.joined = ${true}
        AND su.deleted_at IS NULL
        AND s.deleted_at IS NULL
        AND s.host_id != ${userId}
      ORDER BY su.created_at DESC, su.id ASC, s.id ASC LIMIT 6
    )
    SELECT id, 'joined' AS src, created_at, NULL AS related_id, NULL AS related_name
    FROM profile
    WHERE id = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT id, 'friendship', created_at, friend_id, friend_username FROM recent_friend_rows
    UNION ALL
    SELECT id, 'space', created_at, id, title FROM hosted_spaces
    UNION ALL
    SELECT id, 'space_joined', created_at, id, title FROM joined_spaces
  `;
}

export function otherActivityFeedWithScopeSql(
  viewerId: string,
  userId: string
): Sql<unknown> {
  return sql`
    WITH ${personScopeCtes(viewerId, userId)},
      core_activity AS (${compactCoreSocialSql(userId)}),
      lesson_activity AS (${userLessonsSql(userId)}),
      puzzle_activity AS (${userPuzzlesSql(userId)}),
      match_activity AS (${userMatchesSql(userId)}),
      feed_items AS (
        SELECT id, 'core' AS activity_source, src, created_at, related_id, related_name,
          NULL AS game_id, NULL AS lesson_id, NULL AS title,
          NULL AS outcome, NULL AS white_id, NULL AS black_id, NULL AS red_id, NULL AS blue_id
        FROM core_activity
        UNION ALL
        SELECT id, 'lesson', 'lesson', created_at, NULL, NULL, game_id, lesson_id, NULL,
          NULL, NULL, NULL, NULL, NULL FROM lesson_activity
        UNION ALL
        SELECT id, 'puzzle', src, created_at, NULL, NULL, game_id, NULL, title,
          NULL, NULL, NULL, NULL, NULL FROM puzzle_activity
        UNION ALL
        SELECT id, 'match', 'match', created_at, NULL, NULL, NULL, NULL, NULL,
          outcome, white_id, black_id, red_id, blue_id FROM match_activity
      )
    SELECT id, activity_source, src, created_at, related_id, related_name,
      game_id, lesson_id, title, outcome, white_id, black_id, red_id, blue_id
    FROM feed_items
    UNION ALL
    SELECT r.target_key AS id, 'reaction' AS activity_source, r.emoji AS src, r.created_at,
      r.user_id AS related_id, NULL AS related_name, NULL AS game_id, NULL AS lesson_id,
      NULL AS title, NULL AS outcome, NULL AS white_id, NULL AS black_id, NULL AS red_id, NULL AS blue_id
    FROM profile_activity_reactions AS r
    WHERE r.target_key IN (SELECT src || ':' || id AS target_key FROM feed_items)
      AND r.deleted_at IS NULL
    UNION ALL
    SELECT COALESCE(ps.id, 'scope') AS id, 'scope' AS activity_source,
      COALESCE(ps.space_invites_policy, 'everyone') AS src, ps.created_at AS created_at,
      CASE WHEN _ps_blocked_out.hit = 1 OR _ps_blocked_in.hit = 1 THEN 'blocked'
        WHEN _ps_friend.hit = 1 THEN 'friend' ELSE 'other' END AS related_id,
      '0' AS related_name,
      CASE WHEN ps.account_private = ${true} THEN '1' ELSE '0' END AS game_id,
      COALESCE(ps.activity_visibility, 'everyone') AS lesson_id,
      COALESCE(ps.matches_visibility, 'everyone') AS title,
      COALESCE(ps.friends_visibility, 'everyone') AS outcome,
      COALESCE(ps.presence_visibility, 'everyone') AS white_id,
      COALESCE(ps.profile_visibility, 'everyone') AS black_id,
      COALESCE(ps.stats_visibility, 'everyone') AS red_id,
      COALESCE(ps.friend_requests_policy, 'everyone') AS blue_id
    FROM _ps_friend
    LEFT JOIN _ps_blocked_out ON 1 = 1
    LEFT JOIN _ps_blocked_in ON 1 = 1
    LEFT JOIN profile_privacy_settings AS ps
      ON ps.owner_id = ${userId} AND ps.deleted_at IS NULL
  `;
}

function friendListLookupCtes(userId: string, viewerId: string): Sql<unknown> {
  return sql`
    target_friends AS (
      SELECT id, user_high AS fid
      FROM friends_friendships
      WHERE user_low = ${userId} AND deleted_at IS NULL
      UNION ALL
      SELECT id, user_low AS fid
      FROM friends_friendships
      WHERE user_high = ${userId} AND deleted_at IS NULL
    ),
    viewer_low AS (
      SELECT user_high AS fid
      FROM friends_friendships
      WHERE user_low = ${viewerId} AND deleted_at IS NULL
      GROUP BY user_high
    ),
    viewer_high AS (
      SELECT user_low AS fid
      FROM friends_friendships
      WHERE user_high = ${viewerId} AND deleted_at IS NULL
      GROUP BY user_low
    ),
    outgoing AS (
      SELECT to_user_id AS fid
      FROM friends_requests
      WHERE from_user_id = ${viewerId}
        AND status = 'pending'
        AND deleted_at IS NULL
      GROUP BY to_user_id
    ),
    incoming AS (
      SELECT from_user_id AS fid
      FROM friends_requests
      WHERE to_user_id = ${viewerId}
        AND status = 'pending'
        AND deleted_at IS NULL
      GROUP BY from_user_id
    ),
    blocked_out AS (
      SELECT blocked_id AS fid
      FROM friends_blocks
      WHERE blocker_id = ${viewerId} AND deleted_at IS NULL
      GROUP BY blocked_id
    ),
    blocked_in AS (
      SELECT blocker_id AS fid
      FROM friends_blocks
      WHERE blocked_id = ${viewerId} AND deleted_at IS NULL
      GROUP BY blocker_id
    )
  `;
}

export function otherFriendListWithScopeSql(
  userId: string,
  viewerId: string
): Sql<unknown> {
  return sql`
    WITH ${personScopeCtes(viewerId, userId)},
      ${friendListLookupCtes(userId, viewerId)},
      friend_entries AS (
        SELECT tf.fid, p.username, p.avatar_config,
          CASE
            WHEN tf.fid = ${viewerId} THEN 'self'
            WHEN vl.fid IS NOT NULL THEN 'friend'
            WHEN vh.fid IS NOT NULL THEN 'friend'
            WHEN og.fid IS NOT NULL THEN 'outgoing'
            WHEN ic.fid IS NOT NULL THEN 'incoming'
            ELSE 'none'
          END AS relation,
          NULL AS _scope_priv,
          NULL AS _scope_common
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
      )
    SELECT fid, username, avatar_config, relation, _scope_priv, _scope_common
    FROM friend_entries
    UNION ALL
    SELECT
      '__scope__' AS fid,
      COALESCE(ps.friends_visibility, 'everyone') AS username,
      _ps_p.avatar_config AS avatar_config,
      CASE
        WHEN _ps_blocked_out.hit = 1 OR _ps_blocked_in.hit = 1 THEN 'blocked'
        WHEN _ps_friend.hit = 1 THEN 'friend'
        ELSE 'other'
      END AS relation,
      CASE WHEN ps.account_private = ${true} THEN '1' ELSE '0' END AS _scope_priv,
      '0' AS _scope_common
    FROM _ps_friend
    LEFT JOIN _ps_blocked_out ON 1 = 1
    LEFT JOIN _ps_blocked_in ON 1 = 1
    LEFT JOIN profile_privacy_settings AS ps
      ON ps.owner_id = ${userId} AND ps.deleted_at IS NULL
    LEFT JOIN profile AS _ps_p
      ON _ps_p.id = ${userId} AND _ps_p.deleted_at IS NULL
  `;
}

export function parseActivityScopeRow(
  rows: readonly Record<string, unknown>[]
): PersonScope {
  const scopeRow = rows.find((row) => row['activity_source'] === 'scope');
  if (scopeRow !== undefined) {
    const rawRel = scopeRow['related_id'];
    const relation: PersonScope['relation'] =
      rawRel === 'blocked' || rawRel === 'friend' ? rawRel : 'other';
    return {
      relation,
      friendInCommon: flagSet(scopeRow['related_name']),
      accountPrivate: flagSet(scopeRow['game_id']),
      friendRequestsFrom: friendRequestsOf(scopeRow['blue_id']),
      spaceInvitesFrom: audienceOf(scopeRow['src']),
      sections: {
        profile: audienceOf(scopeRow['black_id']),
        activity: audienceOf(scopeRow['lesson_id']),
        friends: audienceOf(scopeRow['outcome']),
        matches: audienceOf(scopeRow['title']),
        stats: audienceOf(scopeRow['red_id']),
        presence: audienceOf(scopeRow['white_id']),
      },
    };
  }
  const rawPrivacy = rows.find(
    (row) => 'account_private' in row || 'activity_visibility' in row
  );
  if (rawPrivacy !== undefined) {
    const relation: PersonScope['relation'] = flagSet(rawPrivacy['is_blocked'])
      ? 'blocked'
      : flagSet(rawPrivacy['is_friend'])
        ? 'friend'
        : 'other';
    return {
      relation,
      friendInCommon: flagSet(rawPrivacy['has_friend_in_common']),
      accountPrivate: flagSet(rawPrivacy['account_private']),
      friendRequestsFrom: friendRequestsOf(
        rawPrivacy['friend_requests_policy']
      ),
      spaceInvitesFrom: audienceOf(rawPrivacy['space_invites_policy']),
      sections: {
        profile: audienceOf(rawPrivacy['profile_visibility']),
        activity: audienceOf(rawPrivacy['activity_visibility']),
        friends: audienceOf(rawPrivacy['friends_visibility']),
        matches: audienceOf(rawPrivacy['matches_visibility']),
        stats: audienceOf(rawPrivacy['stats_visibility']),
        presence: audienceOf(rawPrivacy['presence_visibility']),
      },
    };
  }
  return { relation: 'other', friendInCommon: false };
}

export function parseFriendsScopeRow(
  rows: readonly Record<string, unknown>[]
): PersonScope {
  const scopeRow = rows.find((row) => row['fid'] === '__scope__');
  if (scopeRow === undefined) {
    return { relation: 'other', friendInCommon: false };
  }
  const rawRel = scopeRow['relation'];
  const relation: PersonScope['relation'] =
    rawRel === 'blocked' || rawRel === 'friend' ? rawRel : 'other';
  return {
    relation,
    friendInCommon: flagSet(scopeRow['_scope_common']),
    accountPrivate: flagSet(scopeRow['_scope_priv']),
    sections: {
      friends: audienceOf(scopeRow['username']),
    },
  };
}
