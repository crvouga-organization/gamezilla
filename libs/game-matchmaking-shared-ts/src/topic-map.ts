import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type {
  TopicMap,
  TopicMapEntry,
} from '@pkgs/sync-engine-shared-ts/topic-map';
import {
  multiplayerTopics,
  multiplayerTopicsByRow,
  multiplayerTopicsForGameId,
  multiplayerTopicsForGameIds,
  profileMatchPeerTopicsByRow,
} from './multiplayer-topics';

const PLAYER_KEYS = ['white_id', 'black_id', 'red_id', 'blue_id'] as const;

function rowOwners(row: Readonly<Record<string, unknown>>): string[] {
  return PLAYER_KEYS.map((key) => String(row[key] ?? '')).filter(
    (id) => id.length > 0
  );
}

function gameTopics(row: Readonly<Record<string, unknown>>, db?: MutationDb) {
  const owners = rowOwners(row);
  return owners.length === 0 && typeof row['id'] === 'string'
    ? multiplayerTopicsForGameId(row['id'], db)
    : multiplayerTopics(owners, db);
}

async function gameTopicsByRow(
  rows: readonly Readonly<Record<string, unknown>>[],
  db?: MutationDb
): Promise<readonly (readonly Topic[])[]> {
  if (rows.length === 1 && rows[0] !== undefined) {
    return [await gameTopics(rows[0], db)];
  }
  const ownersByRow = rows.map(rowOwners);
  const missingGameIds = rows.flatMap((row, index) => {
    const owners = ownersByRow[index];
    return owners !== undefined &&
      owners.length === 0 &&
      typeof row['id'] === 'string' &&
      row['id'].length > 0
      ? [row['id']]
      : [];
  });
  if (missingGameIds.length === 0) {
    return multiplayerTopicsByRow(ownersByRow, db);
  }
  const [byOwners, byGameId] = await Promise.all([
    multiplayerTopicsByRow(ownersByRow, db),
    multiplayerTopicsForGameIds(missingGameIds, db),
  ]);
  return rows.map((row, index) => {
    const owners = ownersByRow[index];
    if (
      owners !== undefined &&
      owners.length === 0 &&
      typeof row['id'] === 'string' &&
      row['id'].length > 0
    ) {
      return byGameId.get(row['id']) ?? [];
    }
    return byOwners[index] ?? [];
  });
}

const ownerTopic = (
  row: Readonly<Record<string, unknown>>,
  ctx: { readonly actorId: string }
) => [`user:${String(row['owner_id'] ?? ctx.actorId)}`] as const;

const ownedRows: TopicMapEntry = {
  topics: (row, ctx, db) =>
    multiplayerTopics([String(row['owner_id'] ?? ctx.actorId)], db),
  topicsByRow: (rows, ctx, db) =>
    multiplayerTopicsByRow(
      rows.map((row) => [String(row['owner_id'] ?? ctx.actorId)]),
      db
    ),
};

export const MULTIPLAYER_TOPIC_MAP = {
  chess_multiplayer_games: {
    topics: (row, _ctx, db) => gameTopics(row, db),
    topicsByRow: (rows, _ctx, db) => gameTopicsByRow(rows, db),
  },
  chess_multiplayer_players: ownedRows,
  chess_opponent_searches: ownedRows,
  chess_multiplayer_ratings: { topics: ownerTopic },
  chess_multiplayer_setups: {
    topics: ownerTopic,
    rowImage: { publish: () => false },
  },
  chess_multiplayer_hands: {
    topics: ownerTopic,
    rowImage: { publish: () => false },
  },
  chess_multiplayer_hidden: {
    topics: () => [],
    rowImage: { publish: () => false },
  },
  chess_multiplayer_commands: { topics: ownerTopic },
} satisfies TopicMap;

export const MULTIPLAYER_FOREIGN_TOPICS = {
  profile: {
    async topics(row, ctx, db) {
      return (await profileMatchPeerTopicsByRow([row], ctx, db))[0] ?? [];
    },
    topicsByRow: profileMatchPeerTopicsByRow,
  },
} satisfies Readonly<
  Record<string, Pick<TopicMapEntry, 'topics' | 'topicsByRow'>>
>;
