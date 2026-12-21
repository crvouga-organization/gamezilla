import type {
  AppLimit,
  AppPolicyKey,
} from '@libs/permissions-shared-ts/permission-catalog';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@libs/permissions-shared-ts/permission-policy';
import { isRestrictedInScope } from '@libs/permissions-shared-ts/resource-roles';
import { onlineSpaceHosts } from '@libs/spaces-shared-ts/queries';
import { spaceRoomTopic } from '@libs/spaces-shared-ts/space-room-topic';
import type { PolicyVersion } from '@pkgs/permissions-shared-ts/policy';
import { policyAt } from '@pkgs/permissions-shared-ts/policy';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import { implementQuery } from '@pkgs/sync-engine-server-ts/implement-query';

type RunnerDb = {
  readonly query: (
    q: Sql<Record<string, unknown>>
  ) => Promise<readonly Record<string, unknown>[]>;
};

const AUTHORITY_WAVE_SIZE = 6;

type SpaceAuthorityReader = Pick<
  RoomServicePort,
  'hasAuthority' | 'onlineAuthorities'
>;

function chunkTopics(
  topics: readonly string[],
  size: number
): readonly (readonly string[])[] {
  const wave = Math.max(1, size);
  const count = Math.ceil(topics.length / wave);
  const chunks: (readonly string[])[] = [];
  for (let i = 0; i < count; i += 1) {
    chunks.push(topics.slice(i * wave, (i + 1) * wave));
  }
  return chunks;
}

async function resolveOnlineTopics(
  rooms: SpaceAuthorityReader,
  topics: readonly string[]
): Promise<ReadonlySet<string>> {
  if (topics.length === 0) return new Set();
  if (rooms.onlineAuthorities !== undefined) {
    return rooms.onlineAuthorities(topics);
  }
  const online = new Set<string>();
  for (const batch of chunkTopics(topics, AUTHORITY_WAVE_SIZE)) {
    const checks = await Promise.all(
      batch.map(async (topic) => ({
        topic,
        online: await rooms.hasAuthority(topic),
      }))
    );
    for (const entry of checks) {
      if (entry.online) online.add(entry.topic);
    }
  }
  return online;
}

const HOST_CONNECT_GRACE_MS = 3_000;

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

function timestampMs(v: unknown): number | null {
  if (v instanceof Date) {
    const ms = v.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof v === 'string' && v.length > 0) {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function withinHostConnectGrace(createdAt: unknown, nowMs: number): boolean {
  const createdMs = timestampMs(createdAt);
  if (createdMs === null) return false;
  const ageMs = nowMs - createdMs;
  return ageMs >= 0 && ageMs < HOST_CONNECT_GRACE_MS;
}

function candidateSpacesCtes(viewerId: string, spaceIds: readonly string[]) {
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
    blocked_users AS (
      SELECT blocked_id AS user_id
      FROM friends_blocks
      WHERE deleted_at IS NULL AND blocker_id = ${viewerId}
      UNION
      SELECT blocker_id AS user_id
      FROM friends_blocks
      WHERE deleted_at IS NULL AND blocked_id = ${viewerId}
    ),
    candidate_spaces AS (
      SELECT s.id, s.visibility, s.host_account_id, s.host_member_id, s.created_at
      FROM spaces AS s
      WHERE s.id IN (${join(spaceIds)})
        AND (s.stopped_at IS NULL AND s.ended_at IS NULL)
        AND s.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM blocked_users AS bu
          WHERE bu.user_id = s.host_account_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM blocked_users AS bu
          WHERE bu.user_id = s.host_member_id
        )
    )
  `;
}

function queryAccessibleCandidateSpaces(
  db: RunnerDb,
  viewerId: string,
  spaceIds: readonly string[]
) {
  return db.query(sql`
    WITH ${candidateSpacesCtes(viewerId, spaceIds)},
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
    SELECT
      cs.id,
      cs.visibility,
      cs.created_at,
      CASE
        WHEN cs.host_account_id = ${viewerId} OR cs.host_member_id = ${viewerId}
        THEN 1 ELSE 0
      END AS is_host,
      CASE WHEN haf.space_id IS NOT NULL THEN 1 ELSE 0 END AS host_account_is_friend,
      CASE WHEN vs.space_id IS NOT NULL THEN 1 ELSE 0 END AS viewer_listed
    FROM candidate_spaces AS cs
    LEFT JOIN host_account_friends AS haf ON haf.space_id = cs.id
    LEFT JOIN viewer_seats AS vs ON vs.space_id = cs.id
  `);
}

function viewerMayEnter(
  policy: PolicyVersion<AppPolicyKey, AppLimit>,
  row: Record<string, unknown>
): boolean {
  if (numOrZero(row['is_host']) > 0) return true;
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

export function createOnlineSpaceHostsRunner(rooms: SpaceAuthorityReader) {
  return implementQuery(onlineSpaceHosts, {
    singleStatement: true,
    authorize: (ctx) =>
      new Promise((resolve) => {
        resolve(ctx.env.actorId.length > 0);
      }),
    async run({ db, env }, { spaceIds }) {
      const uniqueIds = [...new Set(spaceIds)];
      if (uniqueIds.length === 0) return { spaceIds: [] };
      const rows = await queryAccessibleCandidateSpaces(
        db,
        env.actorId,
        uniqueIds
      );
      const nowMs = env.now().getTime();
      const policy = policyAt(DEFAULT_PERMISSION_POLICY, nowMs);
      const authorized = rows
        .filter((row) => viewerMayEnter(policy, row))
        .flatMap((row) => {
          const id = strOrNull(row['id']);
          return id === null
            ? []
            : [
                {
                  id,
                  connecting: withinHostConnectGrace(row['created_at'], nowMs),
                },
              ];
        });
      if (authorized.length === 0) return { spaceIds: [] };
      const toProbe = authorized
        .filter((entry) => !entry.connecting)
        .map((entry) => spaceRoomTopic(entry.id));
      const onlineTopics = await resolveOnlineTopics(rooms, toProbe);
      return {
        spaceIds: authorized
          .filter(
            ({ id, connecting }) =>
              connecting || onlineTopics.has(spaceRoomTopic(id))
          )
          .map((entry) => entry.id),
      };
    },
  });
}
