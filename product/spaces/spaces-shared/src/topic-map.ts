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
import { isSpaceRowStopped } from '@product/space-membership-shared/space-participation-policy';
import { seatAudience, spaceAudience, spaceHosts } from './space-audience';

function spaceHasStopped(held: HeldRows, spaceId: string): boolean {
  return (held['spaces'] ?? []).some(
    (space) => space['id'] === spaceId && isSpaceRowStopped(space)
  );
}

export const SPACES_TOPIC_MAP = {
  spaces: {
    async topics(row, ctx, db) {
      const id = String(row['id'] ?? '');
      return [
        ...new Set([
          ...(id.length > 0 ? [`room:${id}`] : []),
          `user:${ctx.actorId}`,
          ...spaceHosts(row).map((host) => `user:${host}`),
          ...(db === undefined ? [] : await spaceAudience(row, db)),
        ]),
      ];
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
      return (await seatAudience([row], db))[0] ?? [];
    },
    topicsByRow: (rows, _ctx, db) => seatAudience(rows, db),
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
  spaces_kept_rooms: {
    topics: () => [],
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
