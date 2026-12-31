import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type {
  TopicMap,
  TopicMapEntry,
} from '@platform/sync-engine-shared/topic-map';
import {
  hasErasedMatchHistorySeat,
  MATCH_HISTORY_TOPIC_MAP,
} from '@product/match-history-shared/match-history-tables';
import {
  multiplayerTopics,
  multiplayerTopicsByGameId,
  multiplayerTopicsByRow,
  multiplayerTopicsForGameId,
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
) {
  const owners = rows.map(rowOwners);
  const fallbackIds = rows.map((row, index) =>
    owners[index]?.length === 0 && typeof row['id'] === 'string'
      ? row['id']
      : ''
  );
  const [direct, fallback] = await Promise.all([
    multiplayerTopicsByRow(owners, db),
    multiplayerTopicsByGameId(fallbackIds, db),
  ]);
  return direct.map(
    (topics, index) => fallback.get(fallbackIds[index] ?? '') ?? topics
  );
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
    reachesBehindBookmarks: (row) =>
      rowOwners(row).some((id) => id.startsWith('deleted:')) ||
      hasErasedMatchHistorySeat(row['meta']),
  },
  ...MATCH_HISTORY_TOPIC_MAP,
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
  chess_multiplayer_thinking_times: {
    topics: () => [],
    rowImage: { publish: () => false },
  },
  chess_multiplayer_reports: {
    topics: () => [],
    rowImage: { publish: () => false },
  },
  chess_multiplayer_commands: { topics: ownerTopic },
  chess_multiplayer_device_control: {
    topics: ownerTopic,
    rowImage: { publish: () => false },
  },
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
