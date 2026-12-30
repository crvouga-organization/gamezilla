import type { Topic } from '@platform/pubsub-shared/topic';
import sql, { join } from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type {
  HeldRows,
  TopicMap,
  TopicMapCtx,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { ForeignTopicMap } from '@product/app-module-shared/manifest';
import { isSpaceRowStopped } from './space-participation-policy';

function hostTopics(row: Record<string, unknown>): Topic[] {
  const out: Topic[] = [];
  for (const key of ['host_member_id', 'host_account_id'] as const) {
    const v = row[key];
    if (typeof v === 'string' && v.length > 0) out.push(`user:${v}`);
  }
  return out;
}

async function spaceHostTopics(
  db: MutationDb,
  spaceId: string
): Promise<Topic[]> {
  const [host] = await db.query(
    sql<{
      readonly host_member_id: string | null;
      readonly host_account_id: string | null;
    }>`SELECT host_member_id,host_account_id FROM spaces WHERE id=${spaceId} LIMIT 1`
  );
  return host === undefined ? [] : hostTopics(host);
}

async function partyUserTopics(
  db: MutationDb,
  spaceId: string
): Promise<Topic[]> {
  const [rows, hosts] = await Promise.all([
    db.query(
      sql<{
        readonly user_id: string | null;
      }>`SELECT DISTINCT user_id FROM spaces_users WHERE space_id=${spaceId}`
    ),
    spaceHostTopics(db, spaceId),
  ]);
  return [
    ...rows.flatMap(({ user_id: id }): Topic[] => (id ? [`user:${id}`] : [])),
    ...hosts,
  ];
}

async function hostFriendTopics(
  db: MutationDb,
  hostAccountId: string,
  hostMemberId: string
): Promise<Topic[]> {
  const hostIds = [
    ...new Set([hostAccountId, hostMemberId].filter((id) => id.length > 0)),
  ];
  if (hostIds.length === 0) {
    return [];
  }
  const [hostA, hostB] = hostIds;
  const rows = await db.query(
    sql<{
      readonly user_low: string;
      readonly user_high: string;
    }>`SELECT user_low,user_high FROM friends_friendships WHERE deleted_at IS NULL AND (user_low IN (${hostA},${hostB ?? hostA}) OR user_high IN (${hostA},${hostB ?? hostA}))`
  );
  const topics = new Set<Topic>();
  for (const row of rows) {
    for (const hostId of hostIds) {
      const friendId =
        row.user_low === hostId
          ? row.user_high
          : row.user_high === hostId
            ? row.user_low
            : '';
      if (friendId) topics.add(`user:${friendId}`);
    }
  }
  return [...topics];
}

function spaceHasStopped(held: HeldRows, spaceId: string): boolean {
  return (held['spaces'] ?? []).some(
    (space) => space['id'] === spaceId && isSpaceRowStopped(space)
  );
}

export const SPACES_TOPIC_MAP = {
  spaces: {
    async topics(row, ctx, db) {
      const id = String(row['id'] ?? '');
      const base: Topic[] = [
        ...(id.length > 0 ? [`room:${id}`] : []),
        `user:${ctx.actorId}`,
        ...hostTopics(row),
      ];
      if (db === undefined) {
        return [...new Set(base)];
      }
      const friendPromise = hostFriendTopics(
        db,
        String(row['host_account_id'] ?? ''),
        String(row['host_member_id'] ?? '')
      );
      if (isSpaceRowStopped(row)) {
        const [friendTopics, party] = await Promise.all([
          friendPromise,
          partyUserTopics(db, id),
        ]);
        return [...new Set([...base, ...party, ...friendTopics])];
      }
      return [...new Set([...base, ...(await friendPromise)])];
    },
    subscribeTopics(row, ctx, held) {
      const id = String(row['id'] ?? '');
      if (
        id.length === 0 ||
        isSpaceRowStopped(row) ||
        row['deleted_at'] != null
      ) {
        return [];
      }
      const member = (held['spaces_users'] ?? []).some(
        (membership) =>
          membership['space_id'] === id &&
          membership['user_id'] === ctx.actorId &&
          membership['deleted_at'] == null
      );
      return member ? [`room:${id}`] : [];
    },
    reachesBehindBookmarks: (row) =>
      row['host_member_id'] === null && row['host_account_id'] === null,
  },
  spaces_users: {
    async topics(row, _ctx, db) {
      const spaceId = String(row['space_id'] ?? '');
      const userId = String(row['user_id'] ?? '');
      const out: Topic[] = [];
      if (spaceId.length > 0) out.push(`room:${spaceId}`);
      if (userId.length > 0) out.push(`user:${userId}`);
      else if (db !== undefined && spaceId.length > 0)
        out.push(...(await spaceHostTopics(db, spaceId)));
      return out;
    },
    reachesBehindBookmarks: (row) => row['user_id'] === null,
    subscribeTopics(row, ctx, held) {
      if (row['user_id'] !== ctx.actorId) return [];
      const spaceId = String(row['space_id'] ?? '');
      if (spaceId.length === 0 || spaceHasStopped(held, spaceId)) return [];
      return [`room:${spaceId}`];
    },
  },
  spaces_open_sessions: {
    topics: (row, ctx) =>
      row['device_id'] === ctx.deviceId ? [`user:${ctx.actorId}`] : [],
  },
} satisfies TopicMap;

type SpaceUserRow = {
  readonly space_id: string;
  readonly user_id: string;
};

function profileIdOf(row: QueryRow, ctx: TopicMapCtx): string {
  const value = row['id'];
  return typeof value === 'string' && value.length > 0 ? value : ctx.actorId;
}

async function openSpacesForUsers(
  db: MutationDb,
  ids: readonly string[]
): Promise<Map<string, Set<Topic>>> {
  const rows = await db.query(
    sql<SpaceUserRow>`SELECT id AS space_id,host_member_id AS user_id FROM spaces WHERE stopped_at IS NULL AND ended_at IS NULL AND deleted_at IS NULL AND host_member_id IN (${join(ids)}) UNION SELECT id AS space_id,host_account_id AS user_id FROM spaces WHERE stopped_at IS NULL AND ended_at IS NULL AND deleted_at IS NULL AND host_account_id IN (${join(ids)}) UNION SELECT su.space_id,su.user_id FROM spaces_users AS su INNER JOIN spaces AS s ON s.id=su.space_id WHERE su.deleted_at IS NULL AND s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL AND su.user_id IN (${join(ids)})`
  );
  const byUser = new Map<string, Set<Topic>>();
  for (const row of rows) {
    if (row.space_id.length === 0 || row.user_id.length === 0) continue;
    let topics = byUser.get(row.user_id);
    if (topics === undefined) {
      topics = new Set();
      byUser.set(row.user_id, topics);
    }
    topics.add(`room:${row.space_id}`);
  }
  return byUser;
}

async function profileSpaceTopicsByRow(
  rows: readonly QueryRow[],
  ctx: TopicMapCtx,
  db?: MutationDb
): Promise<readonly (readonly Topic[])[]> {
  if (db === undefined || rows.length === 0) return rows.map(() => []);
  const rowIds = rows.map((row) => profileIdOf(row, ctx));
  const ids = [...new Set(rowIds.filter((id) => id.length > 0))];
  if (ids.length === 0) return rows.map(() => []);
  const byUser = await openSpacesForUsers(db, ids);
  return rowIds.map((id) => [...(byUser.get(id) ?? [])]);
}

function openSpaceId(space: QueryRow): string | null {
  if (isSpaceRowStopped(space) || space['deleted_at'] != null) return null;
  const id = space['id'];
  return typeof id === 'string' && id.length > 0 ? id : null;
}

function profileMemberships(
  held: HeldRows,
  actorId: string,
  peers: ReadonlySet<string>
) {
  const joined = new Set<string>();
  const shared = new Set<string>();
  for (const membership of held['spaces_users'] ?? []) {
    if (membership['deleted_at'] != null) continue;
    const room = membership['space_id'];
    const user = membership['user_id'];
    if (typeof room !== 'string' || typeof user !== 'string') continue;
    if (user === actorId) joined.add(room);
    if (peers.has(user)) shared.add(room);
  }
  return { joined, shared };
}

function sharedProfileRooms(
  held: HeldRows,
  actorId: string,
  peers: ReadonlySet<string>
) {
  const { joined, shared } = profileMemberships(held, actorId, peers);
  const topics: Topic[] = [];
  for (const space of held['spaces'] ?? []) {
    const id = openSpaceId(space);
    if (id === null) continue;
    const hosts = [space['host_member_id'], space['host_account_id']];
    if (!joined.has(id) && !hosts.includes(actorId)) continue;
    if (
      shared.has(id) ||
      hosts.some((host) => typeof host === 'string' && peers.has(host))
    )
      topics.push(`room:${id}`);
  }
  return topics;
}

function profileSpaceSubscribeTopics(
  rows: readonly QueryRow[],
  ctx: TopicMapCtx,
  held: HeldRows
): readonly Topic[] {
  const peers = new Set<string>();
  for (const row of rows) {
    const id = profileIdOf(row, ctx);
    if (id && id !== ctx.actorId) peers.add(id);
  }
  if (!peers.size) return [];
  return sharedProfileRooms(held, ctx.actorId, peers);
}

export const SPACES_FOREIGN_TOPICS = {
  profile: {
    async topics(row, ctx, db) {
      return (await profileSpaceTopicsByRow([row], ctx, db))[0] ?? [];
    },
    topicsByRow: profileSpaceTopicsByRow,
    subscribeTopics: (row, ctx, held) =>
      profileSpaceSubscribeTopics([row], ctx, held),
    subscribeTopicsForRows: profileSpaceSubscribeTopics,
  },
} satisfies ForeignTopicMap;
