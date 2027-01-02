import type { PolicyVersion } from '@platform/policy-shared/policy';
import { policyAt } from '@platform/policy-shared/policy';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { writtenText } from '@product/moderation-shared/user-written';
import type {
  AppLimit,
  AppPolicyKey,
} from '@product/permissions-shared/permission-catalog';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { isRestrictedInScope } from '@product/permissions-shared/resource-roles';
import {
  type RecommendedSpace,
  recommendedSpaces,
  type SpaceRecommendationReason,
} from '@product/spaces-shared/recommended-spaces-query';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';

type RunnerDb = {
  readonly query: (
    q: Sql<Record<string, unknown>>
  ) => Promise<readonly Record<string, unknown>[]>;
};

function toBool(v: unknown): boolean {
  return v === true || (typeof v === 'number' && v !== 0);
}

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function numOrZero(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function hostPresenceAllowed(
  row: Record<string, unknown>,
  hostIsFriend: boolean
): boolean {
  const presenceVis = strOrNull(row['host_presence_vis']) ?? 'everyone';
  if (presenceVis === 'nobody') return false;
  const restricted =
    presenceVis === 'friends' || toBool(row['host_account_private']);
  return !restricted || hostIsFriend;
}

function computeSpaceScore(row: Record<string, unknown>): {
  readonly score: number;
  readonly reason: SpaceRecommendationReason;
} {
  const hostIsFriend = numOrZero(row['host_is_friend']) > 0;
  const friendsInside = numOrZero(row['friends_inside']);
  let score = Math.min(numOrZero(row['participant_count']), 8) * 5;
  let reason: SpaceRecommendationReason = 'active_now';

  if (friendsInside > 0) {
    score += friendsInside * 40;
    reason = 'friends_inside';
  } else if (hostIsFriend) {
    score += 32;
    reason = 'hosted_by_friend';
  }
  return { score: Math.max(score, 1), reason };
}

function scoreSpace(row: Record<string, unknown>): RecommendedSpace | null {
  const hostIsFriend = numOrZero(row['host_is_friend']) > 0;
  if (!hostPresenceAllowed(row, hostIsFriend)) return null;
  const { score, reason } = computeSpaceScore(row);
  return {
    spaceId: String(row['id'] ?? ''),
    title: writtenText('spaceTitle', row['title']),
    hostId: String(row['host_id'] ?? ''),
    hostUsername: writtenText('username', row['host_username']),
    hostAvatarConfig: row['host_avatar_config'] ?? null,
    participantCount: numOrZero(row['participant_count']),
    friendsInsideCount: numOrZero(row['friends_inside']),
    hostLocationLabel: null,
    reason,
    score,
  };
}

const CANDIDATE_SPACES = 200;

function viewerTiesCtes(viewerId: string) {
  return sql`
    viewer_friends AS (
      SELECT user_high AS friend_id
      FROM friends_friendships
      WHERE deleted_at IS NULL AND user_low = ${viewerId}
      UNION ALL
      SELECT user_low AS friend_id
      FROM friends_friendships
      WHERE deleted_at IS NULL AND user_high = ${viewerId}
    ),
    blocked_users AS (
      SELECT blocked_id AS user_id
      FROM friends_blocks
      WHERE deleted_at IS NULL AND blocker_id = ${viewerId}
      UNION ALL
      SELECT blocker_id AS user_id
      FROM friends_blocks
      WHERE deleted_at IS NULL AND blocked_id = ${viewerId}
    ),
    viewer_seat_spaces AS (
      SELECT space_id, joined FROM spaces_users
      WHERE user_id = ${viewerId} AND deleted_at IS NULL
    ),
    known_people AS (
      SELECT f.user_high AS user_id
      FROM friends_friendships AS f
      INNER JOIN viewer_friends AS vf ON vf.friend_id = f.user_low
      WHERE f.deleted_at IS NULL
      UNION
      SELECT f.user_low AS user_id
      FROM friends_friendships AS f
      INNER JOIN viewer_friends AS vf ON vf.friend_id = f.user_high
      WHERE f.deleted_at IS NULL
      UNION
      SELECT other.user_id
      FROM viewer_seat_spaces AS mine
      INNER JOIN spaces_users AS other ON other.space_id = mine.space_id
      WHERE mine.joined = ${true} AND other.joined = ${true}
        AND other.deleted_at IS NULL AND other.user_id IS NOT NULL
    ),
    likely_friends AS (
      SELECT known.user_id
      FROM known_people AS known
      LEFT JOIN profile_privacy_settings AS shown
        ON shown.owner_id = known.user_id AND shown.deleted_at IS NULL
      WHERE COALESCE(shown.discoverable_in_recommendations, ${true}) = ${true}
    ),
    connected_spaces AS (
      SELECT mine.space_id FROM viewer_seat_spaces AS mine
      UNION
      SELECT seat.space_id
      FROM viewer_friends AS vf
      INNER JOIN spaces_users AS seat ON seat.user_id = vf.friend_id
      WHERE seat.deleted_at IS NULL AND seat.joined = ${true}
    )
  `;
}

function spacesWithTiesCte(viewerId: string) {
  return sql`
    candidate_spaces AS (
      SELECT
        s.id, s.title, s.host_account_id AS host_id, s.visibility,
        s.host_account_id, s.host_member_id,
        p.username AS host_username, p.avatar_config AS host_avatar_config
      FROM spaces AS s
      INNER JOIN profile AS p ON p.id = s.host_account_id AND p.deleted_at IS NULL
      WHERE (s.stopped_at IS NULL AND s.ended_at IS NULL) AND s.deleted_at IS NULL AND s.host_account_id <> ${viewerId}
        AND NOT EXISTS (
          SELECT 1 FROM spaces_users AS mine
          WHERE mine.space_id = s.id AND mine.user_id = ${viewerId}
            AND mine.deleted_at IS NULL AND mine.joined = ${true}
        )
        AND NOT EXISTS (
          SELECT 1 FROM blocked_users AS bu WHERE bu.user_id = s.host_account_id
        )
        AND (
          s.host_account_id IN (SELECT tie.friend_id FROM viewer_friends AS tie)
          OR s.host_member_id IN (SELECT tie.friend_id FROM viewer_friends AS tie)
          OR s.host_account_id IN (SELECT tie.user_id FROM likely_friends AS tie)
          OR s.id IN (SELECT tie.space_id FROM connected_spaces AS tie)
        )
        AND (
          COALESCE(s.discoverable, ${true}) = ${true}
          OR EXISTS (
            SELECT 1 FROM viewer_friends AS knows_host
            WHERE knows_host.friend_id = s.host_account_id
          )
          OR EXISTS (
            SELECT 1 FROM viewer_friends AS knows_member
            WHERE knows_member.friend_id = s.host_member_id
          )
          OR EXISTS (
            SELECT 1 FROM spaces_users AS invited
            WHERE invited.space_id = s.id AND invited.user_id = ${viewerId}
              AND invited.deleted_at IS NULL
          )
        )
      ORDER BY s.updated_at DESC, s.id ASC, p.id ASC
      LIMIT ${CANDIDATE_SPACES}
    )
  `;
}

function visibleOccupancyCte() {
  return sql`
    space_stats AS (
      SELECT
        su.space_id,
        SUM(CASE
          WHEN vf.friend_id IS NOT NULL THEN 1
          WHEN COALESCE(privacy.presence_visibility, 'everyone') = 'everyone'
            AND COALESCE(privacy.account_private, ${false}) = ${false} THEN 1
          ELSE 0
        END) AS participant_count,
        COUNT(vf.friend_id) AS friends_inside
      FROM spaces_users AS su
      INNER JOIN candidate_spaces AS cs ON cs.id = su.space_id
      LEFT JOIN viewer_friends AS vf ON vf.friend_id = su.user_id
      LEFT JOIN profile_privacy_settings AS privacy
        ON privacy.owner_id = su.user_id AND privacy.deleted_at IS NULL
      WHERE su.deleted_at IS NULL AND su.joined = ${true}
        AND su.user_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM blocked_users AS blocked WHERE blocked.user_id = su.user_id
        )
        AND COALESCE(privacy.presence_visibility, 'everyone') <> 'nobody'
      GROUP BY su.space_id
    )
  `;
}

function viewerAdmissionCtes(viewerId: string) {
  return sql`
    host_account_friends AS (
      SELECT cs.id AS space_id
      FROM candidate_spaces AS cs
      INNER JOIN viewer_friends AS af ON af.friend_id = cs.host_account_id
      UNION
      SELECT cs.id AS space_id
      FROM candidate_spaces AS cs
      INNER JOIN viewer_friends AS mf ON mf.friend_id = cs.host_member_id
    ),
    viewer_seats AS (
      SELECT DISTINCT seat.space_id
      FROM spaces_users AS seat
      INNER JOIN candidate_spaces AS cs ON cs.id = seat.space_id
      WHERE seat.user_id = ${viewerId} AND seat.deleted_at IS NULL
    )
  `;
}

function queryCandidateSpaces(db: RunnerDb, viewerId: string) {
  return db.query(sql`
    WITH ${viewerTiesCtes(viewerId)}, ${spacesWithTiesCte(viewerId)}, ${visibleOccupancyCte()}, ${viewerAdmissionCtes(viewerId)}
    SELECT
      cs.id, cs.title, cs.host_id, cs.host_username, cs.host_avatar_config,
      ps.presence_visibility AS host_presence_vis,
      ps.account_private AS host_account_private,
      CASE WHEN hvf.friend_id IS NOT NULL THEN 1 ELSE 0 END AS host_is_friend,
      CASE WHEN haf.space_id IS NOT NULL THEN 1 ELSE 0 END AS host_account_is_friend,
      CASE WHEN vs.space_id IS NOT NULL THEN 1 ELSE 0 END AS viewer_listed,
      cs.visibility,
      COALESCE(ss.participant_count, 0) AS participant_count,
      COALESCE(ss.friends_inside, 0) AS friends_inside
    FROM candidate_spaces AS cs
    LEFT JOIN profile_privacy_settings AS ps ON ps.owner_id = cs.host_id AND ps.deleted_at IS NULL
    LEFT JOIN viewer_friends AS hvf ON hvf.friend_id = cs.host_id
    LEFT JOIN space_stats AS ss ON ss.space_id = cs.id
    LEFT JOIN host_account_friends AS haf ON haf.space_id = cs.id
    LEFT JOIN viewer_seats AS vs ON vs.space_id = cs.id
  `);
}

function viewerMayJoin(
  policy: PolicyVersion<AppPolicyKey, AppLimit>,
  row: Record<string, unknown>
): boolean {
  return !isRestrictedInScope({
    policy,
    key: PERMISSION.spacesJoin,
    scope: {
      spacePresence: null,
      spaceAdmission: {
        visibility: strOrNull(row['visibility']) ?? 'private',
        listed: numOrZero(row['viewer_listed']) > 0,
        friendOfHost: numOrZero(row['host_account_is_friend']) > 0,
      },
    },
  });
}

const MAX_AUTHORITY_WAVE = 24;

type SpaceAuthorityReader = Pick<
  RoomServicePort,
  'hasAuthority' | 'onlineAuthorities'
>;

function authorityWaves(
  spaces: readonly RecommendedSpace[],
  limit: number
): readonly (readonly RecommendedSpace[])[] {
  const first = Math.min(limit, MAX_AUTHORITY_WAVE);
  const later = Math.ceil((spaces.length - first) / MAX_AUTHORITY_WAVE);
  return [
    spaces.slice(0, first),
    ...Array.from({ length: Math.max(0, later) }, (_, wave) => {
      const at = first + wave * MAX_AUTHORITY_WAVE;
      return spaces.slice(at, at + MAX_AUTHORITY_WAVE);
    }),
  ];
}

async function firstOpenSpaces(
  spaces: readonly RecommendedSpace[],
  limit: number,
  rooms: SpaceAuthorityReader
): Promise<readonly RecommendedSpace[]> {
  const open: RecommendedSpace[] = [];
  for (const batch of authorityWaves(spaces, limit)) {
    if (open.length >= limit) break;
    const online = await Promise.all(
      batch.map((space) => rooms.hasAuthority(spaceRoomTopic(space.spaceId)))
    );
    open.push(...batch.filter((_, index) => online[index] === true));
  }
  return open.slice(0, limit);
}

async function filterOnlineHosts(
  spaces: readonly RecommendedSpace[],
  limit: number,
  rooms: SpaceAuthorityReader | undefined
): Promise<readonly RecommendedSpace[]> {
  if (limit <= 0) return [];
  if (rooms === undefined || spaces.length === 0) return spaces.slice(0, limit);
  if (rooms.onlineAuthorities !== undefined) {
    const online = await rooms.onlineAuthorities(
      spaces.map((space) => spaceRoomTopic(space.spaceId)),
      { limit }
    );
    return spaces
      .filter((space) => online.has(spaceRoomTopic(space.spaceId)))
      .slice(0, limit);
  }
  return firstOpenSpaces(spaces, limit, rooms);
}

export function createRecommendedSpacesRunner(rooms?: SpaceAuthorityReader) {
  return implementQuery(recommendedSpaces, {
    singleStatement: true,
    authorize: async (ctx) => ctx.env.actorId.length > 0,
    async run({ db, env }, { limit }) {
      const candidates = await queryCandidateSpaces(db, env.actorId);
      const policy = policyAt(DEFAULT_PERMISSION_POLICY, env.now().getTime());
      const ranked = candidates
        .filter((row) => viewerMayJoin(policy, row))
        .map(scoreSpace)
        .filter((item): item is RecommendedSpace => item !== null)
        .sort((a, b) => b.score - a.score);
      const online = await filterOnlineHosts(ranked, limit, rooms);
      return { spaces: online };
    },
  });
}

export const recommendedSpacesRunner = createRecommendedSpacesRunner();
