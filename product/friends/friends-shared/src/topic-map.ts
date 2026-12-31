import sql, { join } from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type {
  CompanionFanoutRows,
  TopicMap,
  TopicMapCtx,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { ForeignTopicMap } from '@product/app-module-shared/manifest';

type FriendshipPair = {
  readonly user_low: string;
  readonly user_high: string;
};

function profileIdOf(row: QueryRow, ctx: TopicMapCtx): string {
  const value = row['id'];
  return typeof value === 'string' && value.length > 0 ? value : ctx.actorId;
}

function addFriendTopic(
  byUser: Map<string, Set<string>>,
  ownerId: string,
  friendId: string
): void {
  if (ownerId.length === 0 || friendId.length === 0) return;
  let topics = byUser.get(ownerId);
  if (topics === undefined) {
    topics = new Set();
    byUser.set(ownerId, topics);
  }
  topics.add(`user:${friendId}`);
}

async function profileFriendTopicsByRow(
  rows: readonly QueryRow[],
  ctx: TopicMapCtx,
  db?: MutationDb
): Promise<readonly (readonly string[])[]> {
  if (db === undefined || rows.length === 0) return rows.map(() => []);
  const rowIds = rows.map((row) => profileIdOf(row, ctx));
  const ids: readonly string[] = [
    ...new Set(rowIds.filter((id) => id.length > 0)),
  ];
  if (ids.length === 0) return rows.map(() => []);
  const pairs = await db.query(sql<FriendshipPair>`
    SELECT user_low, user_high
    FROM friends_friendships
    WHERE deleted_at IS NULL
      AND (user_low IN (${join(ids)}) OR user_high IN (${join(ids)}))
  `);
  const wanted = new Set(ids);
  const byUser = new Map<string, Set<string>>();
  for (const pair of pairs) {
    if (wanted.has(pair.user_low)) {
      addFriendTopic(byUser, pair.user_low, pair.user_high);
    }
    if (wanted.has(pair.user_high)) {
      addFriendTopic(byUser, pair.user_high, pair.user_low);
    }
  }
  return rowIds.map((id) => [...(byUser.get(id) ?? [])]);
}

export const FRIENDS_FOREIGN_TOPICS = {
  profile: {
    async topics(row, ctx, db) {
      return (await profileFriendTopicsByRow([row], ctx, db))[0] ?? [];
    },
    topicsByRow: profileFriendTopicsByRow,
  },
} satisfies ForeignTopicMap;

function liveFriendshipPairs(rows: readonly QueryRow[]): FriendshipPair[] {
  const pairs: FriendshipPair[] = [];
  for (const row of rows) {
    if (row['deleted_at'] != null) continue;
    const low = row['user_low'];
    const high = row['user_high'];
    if (typeof low !== 'string' || typeof high !== 'string') continue;
    if (low.length === 0 || high.length === 0 || low === high) continue;
    pairs.push({ user_low: low, user_high: high });
  }
  return pairs;
}

function attachPeerProfile(
  out: Map<string, { profile: QueryRow[] }>,
  recipientId: string,
  peer: QueryRow | undefined
): void {
  if (peer === undefined) return;
  const topic = `user:${recipientId}`;
  const existing = out.get(topic);
  if (existing === undefined) {
    out.set(topic, { profile: [peer] });
    return;
  }
  if (!existing.profile.some((row) => row['id'] === peer['id'])) {
    existing.profile.push(peer);
  }
}

async function friendshipPeerProfiles(args: {
  readonly rows: readonly QueryRow[];
  readonly db: MutationDb;
}): Promise<CompanionFanoutRows> {
  const pairs = liveFriendshipPairs(args.rows);
  if (pairs.length === 0) return new Map();
  const ids: readonly string[] = [
    ...new Set(pairs.flatMap((p) => [p.user_low, p.user_high])),
  ];
  const profiles = await args.db.query(sql<QueryRow>`
    SELECT id, created_at, username, username_norm, avatar_config,
      username_changed_at, account_kind, deleted_at
    FROM profile
    WHERE id IN (${join(ids)})
  `);
  const byId = new Map<string, QueryRow>();
  for (const row of profiles) {
    const id = row['id'];
    if (typeof id === 'string' && id.length > 0) byId.set(id, row);
  }
  const out = new Map<string, { profile: QueryRow[] }>();
  for (const pair of pairs) {
    attachPeerProfile(out, pair.user_low, byId.get(pair.user_high));
    attachPeerProfile(out, pair.user_high, byId.get(pair.user_low));
  }
  return out;
}

export const FRIENDS_TOPIC_MAP = {
  friends_friendships: {
    topics(row) {
      return [
        `user:${String(row['user_low'])}`,
        `user:${String(row['user_high'])}`,
      ];
    },
    reachesBehindBookmarks: () => true,
    rowImage: {
      companionRows: friendshipPeerProfiles,
    },
  },
  friends_requests: {
    topics(row) {
      return [
        `user:${String(row['from_user_id'])}`,
        `user:${String(row['to_user_id'])}`,
      ];
    },
  },
  friends_reports: { topics: () => [] },
  friends_blocks: {
    topics(row) {
      return [
        `user:${String(row['blocker_id'])}`,
        `user:${String(row['blocked_id'])}`,
      ];
    },
  },
} satisfies TopicMap;
