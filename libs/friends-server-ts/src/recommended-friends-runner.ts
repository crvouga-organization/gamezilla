import {
  type FriendRecommendationReason,
  type RecommendedFriend,
  recommendedFriends,
} from '@libs/friends-shared-ts/recommended-friends-query';
import { writtenText } from '@libs/moderation-shared-ts/user-written';
import type { AccessScope } from '@libs/permissions-shared-ts/access-scope';
import {
  type ScopedDecider,
  scopedDeciderForActor,
} from '@libs/permissions-shared-ts/decide-for-actor';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { readAccess } from '@libs/permissions-shared-ts/read-access';
import { getRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { implementQuery } from '@pkgs/sync-engine-server-ts/implement-query';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import { isMissingRelation } from './missing-relation';

type ScoreAccum = {
  score: number;
  readonly reasons: FriendRecommendationReason[];
};

function scoreSocialSignals(
  row: Record<string, unknown>,
  acc: ScoreAccum
): void {
  const mutual = Number(row['mutual_count'] ?? 0);
  if (mutual > 0) {
    acc.score += Math.min(mutual, 5) * 30;
    acc.reasons.push({ code: 'mutual_friends', count: mutual });
  }
  const sharedMatches = Number(row['shared_matches'] ?? 0);
  if (sharedMatches > 0) {
    acc.score += Math.min(sharedMatches, 4) * 25;
    acc.reasons.push({ code: 'played_together', count: sharedMatches });
  }
  const sharedSpaces = Number(row['shared_spaces'] ?? 0);
  if (sharedSpaces > 0) {
    acc.score += Math.min(sharedSpaces, 3) * 20;
    acc.reasons.push({ code: 'shared_space', count: sharedSpaces });
  }
}

function candidateScope(row: Record<string, unknown>): AccessScope {
  const takes = row['friend_requests_policy'];
  return {
    person: {
      relation: 'other',
      friendInCommon: Number(row['mutual_count'] ?? 0) > 0,
      friendRequestsFrom:
        takes === 'friends_of_friends' || takes === 'nobody'
          ? takes
          : 'everyone',
    },
  };
}

function scoreCandidate(row: Record<string, unknown>): RecommendedFriend {
  const mutual = Number(row['mutual_count'] ?? 0);
  const acc: ScoreAccum = { score: 0, reasons: [] };
  scoreSocialSignals(row, acc);
  if (row['play_style'] && row['play_style'] === row['viewer_play_style']) {
    acc.score += 6;
    acc.reasons.push({ code: 'same_play_style' });
  }
  return {
    userId: String(row['id'] ?? ''),
    username: writtenText('username', row['username']),
    avatarConfig: row['avatar_config'] ?? null,
    distanceKm: null,
    mutualFriendsCount: mutual,
    score: Math.max(acc.score, 1),
    reasons: acc.reasons.slice(0, 4),
  };
}

function candidatePoolCtes(viewerId: string) {
  return sql`
    viewer_friends AS (
      SELECT user_high AS friend_id
      FROM friends_friendships
      WHERE deleted_at IS NULL AND user_low = ${viewerId}
      UNION
      SELECT user_low AS friend_id
      FROM friends_friendships
      WHERE deleted_at IS NULL AND user_high = ${viewerId}
    ),
    excluded_users AS (
      SELECT friend_id AS user_id
      FROM viewer_friends
      UNION
      SELECT blocked_id AS user_id
      FROM friends_blocks
      WHERE deleted_at IS NULL AND blocker_id = ${viewerId}
      UNION
      SELECT blocker_id AS user_id
      FROM friends_blocks
      WHERE deleted_at IS NULL AND blocked_id = ${viewerId}
      UNION
      SELECT to_user_id AS user_id
      FROM friends_requests
      WHERE deleted_at IS NULL AND status IN ('pending','declined') AND from_user_id = ${viewerId}
      UNION
      SELECT from_user_id AS user_id
      FROM friends_requests
      WHERE deleted_at IS NULL AND status IN ('pending','declined') AND to_user_id = ${viewerId}
    )
  `;
}

function candidateSignalCtes(viewerId: string) {
  return sql`
    mutual_edges AS (
      SELECT f.user_high AS candidate_id
      FROM friends_friendships AS f
      INNER JOIN viewer_friends AS vf ON vf.friend_id = f.user_low
      WHERE f.deleted_at IS NULL
      UNION ALL
      SELECT f.user_low AS candidate_id
      FROM friends_friendships AS f
      INNER JOIN viewer_friends AS vf ON vf.friend_id = f.user_high
      WHERE f.deleted_at IS NULL
    ),
    mutual_counts AS (
      SELECT mutual_edges.candidate_id, COUNT(*) AS mutual_count
      FROM mutual_edges
      GROUP BY mutual_edges.candidate_id
    ),
    shared_space_counts AS (
      SELECT su2.user_id AS candidate_id, COUNT(*) AS shared_spaces
      FROM spaces_users AS su1
      INNER JOIN spaces_users AS su2 ON su2.space_id = su1.space_id
      WHERE su1.user_id = ${viewerId} AND su1.deleted_at IS NULL AND su2.deleted_at IS NULL AND su1.joined = TRUE AND su2.joined = TRUE
      GROUP BY su2.user_id
    )
  `;
}

function sharedMatchCtes(viewerId: string) {
  return sql`
    viewer_games AS (
      SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE deleted_at IS NULL AND white_id = ${viewerId}
      UNION
      SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE deleted_at IS NULL AND black_id = ${viewerId}
      UNION
      SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE deleted_at IS NULL AND red_id = ${viewerId}
      UNION
      SELECT id, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games WHERE deleted_at IS NULL AND blue_id = ${viewerId}
    ),
    viewer_players AS (
      SELECT id, white_id AS user_id FROM viewer_games
      UNION
      SELECT id, black_id AS user_id FROM viewer_games
      UNION
      SELECT id, red_id AS user_id FROM viewer_games
      UNION
      SELECT id, blue_id AS user_id FROM viewer_games
    ),
    shared_match_counts AS (
      SELECT viewer_players.user_id AS candidate_id, COUNT(*) AS shared_matches
      FROM viewer_players
      WHERE viewer_players.user_id <> ''
      GROUP BY viewer_players.user_id
    )
  `;
}

function queryCandidates(
  db: QueryCtx['db'],
  viewerId: string,
  since: string,
  includeSharedMatches: boolean
) {
  return db.query(sql`
    WITH ${candidatePoolCtes(viewerId)},
    ${candidateSignalCtes(viewerId)},
    ${
      includeSharedMatches
        ? sharedMatchCtes(viewerId)
        : sql`shared_match_counts AS (
            SELECT id AS candidate_id, 0 AS shared_matches
            FROM profile WHERE FALSE
          )`
    },
    connected AS (
      SELECT candidate_id FROM mutual_counts
      UNION SELECT candidate_id FROM shared_space_counts
      UNION SELECT candidate_id FROM shared_match_counts
    ),
    candidate_profiles AS (
      SELECT
        p.id, p.username, p.avatar_config,
        ps.friend_requests_policy
      FROM connected AS c INNER JOIN profile AS p ON p.id = c.candidate_id
      LEFT JOIN profile_privacy_settings AS ps ON ps.owner_id = p.id AND ps.deleted_at IS NULL
      WHERE p.id <> ${viewerId} AND p.deleted_at IS NULL AND p.username_norm > ''
        AND COALESCE(ps.discoverable_in_recommendations, ${true}) = ${true}
        AND NOT EXISTS (
          SELECT 1 FROM excluded_users AS eu WHERE eu.user_id = p.id
        )
        AND COALESCE(p.account_kind, '') <> 'synthetic'
        AND COALESCE(ps.account_private, FALSE) = FALSE
        AND COALESCE(ps.profile_visibility, 'everyone') = 'everyone'
        AND COALESCE(ps.friend_requests_policy, 'everyone') <> 'nobody'
    )
    SELECT
      cp.id, cp.username, cp.avatar_config,
      d.play_style,
      cp.friend_requests_policy,
      COALESCE(mc.mutual_count, 0) AS mutual_count,
      COALESCE(sc.shared_spaces, 0) AS shared_spaces,
      COALESCE(sm.shared_matches, 0) AS shared_matches,
      vd.play_style AS viewer_play_style
    FROM candidate_profiles AS cp
    LEFT JOIN profile_details AS d ON d.owner_id = cp.id AND d.deleted_at IS NULL
    LEFT JOIN mutual_counts AS mc ON mc.candidate_id = cp.id
    LEFT JOIN shared_space_counts AS sc ON sc.candidate_id = cp.id
    LEFT JOIN shared_match_counts AS sm ON sm.candidate_id = cp.id
    LEFT JOIN profile_details AS vd ON vd.owner_id = ${viewerId} AND vd.deleted_at IS NULL
    WHERE NOT EXISTS (SELECT 1 FROM friends_reports AS restriction WHERE restriction.subject_id=cp.id AND restriction.decision='restrict' AND restriction.reviewed_at > ${since})
    AND NOT EXISTS (
        SELECT 1 FROM friends_reports AS r
        INNER JOIN profile AS reporter ON reporter.id = r.reporter_id
        WHERE r.subject_id = cp.id AND r.decision IS NULL AND r.created_at >= ${since}
          AND reporter.created_at < ${since} AND reporter.deleted_at IS NULL
          AND COALESCE(reporter.account_kind, '') <> 'synthetic'
        GROUP BY r.subject_id HAVING COUNT(DISTINCT r.reporter_id) >= 3
      )
  `);
}

async function readCandidates(
  db: QueryCtx['db'],
  viewerId: string,
  nowMs: number
) {
  // Temporarily stop promoting repeatedly reported accounts. New accounts
  // cannot immediately suppress a player and reports never ban anyone.
  const since = new Date(nowMs - 7 * 86400000).toISOString();
  try {
    return await queryCandidates(db, viewerId, since, true);
  } catch (error: unknown) {
    if (
      isMissingRelation(error) &&
      String(error).includes('chess_multiplayer_games')
    ) {
      return queryCandidates(db, viewerId, since, false);
    }
    throw error;
  }
}

const MAX_REQUESTABLE_SCOPE: AccessScope = {
  person: {
    relation: 'other',
    friendInCommon: true,
    friendRequestsFrom: 'everyone',
  },
};

function scoreRecommendations(
  candidates: readonly Record<string, unknown>[],
  decide: ScopedDecider,
  limit: number
) {
  const scored = candidates
    .filter(
      (row) =>
        decide(PERMISSION.friendsSendRequest, candidateScope(row)).allowed
    )
    .map((row) => scoreCandidate(row))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.mutualFriendsCount - a.mutualFriendsCount ||
        a.userId.localeCompare(b.userId)
    )
    .slice(0, limit);
  return { recommendations: scored };
}

export const recommendedFriendsRunner = implementQuery(recommendedFriends, {
  singleStatement: true,
  async authorize({ db, env }) {
    if (env.actorId.length === 0) return false;
    await readAccess(db, env, env.now().getTime());
    return true;
  },
  async run({ db, env }, { limit }) {
    const nowMs = env.now().getTime();
    if (getRequestReadScope(db) !== undefined) {
      const decide = await scopedDeciderForActor(db, {
        identity: env,
        nowMs,
        clientAtMs: nowMs,
      });
      if (
        !decide(PERMISSION.friendsSendRequest, MAX_REQUESTABLE_SCOPE).allowed
      ) {
        return { recommendations: [] };
      }
      const candidates = await readCandidates(db, env.actorId, nowMs);
      return scoreRecommendations(candidates, decide, limit);
    }
    const [candidates, decide] = await Promise.all([
      readCandidates(db, env.actorId, nowMs),
      scopedDeciderForActor(db, { identity: env, nowMs, clientAtMs: nowMs }),
    ]);
    return scoreRecommendations(candidates, decide, limit);
  },
});
