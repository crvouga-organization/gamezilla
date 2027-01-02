import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { NOTIFY_ONLY } from '@platform/sync-engine-shared/row-image-guard';
import {
  SERVER_PRIVATE,
  type TopicMap,
  type TopicMapEntry,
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

const ownerOf = (
  row: Readonly<Record<string, unknown>>,
  ctx: { readonly actorId: string }
) => String(row['owner_id'] ?? ctx.actorId);

const ownerTopic = (
  row: Readonly<Record<string, unknown>>,
  ctx: { readonly actorId: string }
) => [`user:${ownerOf(row, ctx)}`] as const;

const ownedRows: TopicMapEntry = {
  topics: (row, ctx, db) => multiplayerTopics([ownerOf(row, ctx)], db),
  topicsByRow: (rows, ctx, db) =>
    multiplayerTopicsByRow(
      rows.map((row) => [ownerOf(row, ctx)]),
      db
    ),
};

const noRowImage = { publish: () => false } as const;
const ownerPrivate = {
  topics: ownerTopic,
  rowImage: noRowImage,
} satisfies TopicMapEntry;

export const MULTIPLAYER_TOPIC_MAP = {
  chess_multiplayer_games: {
    topics: (row, _ctx, db) => gameTopics(row, db),
    topicsByRow: (rows, _ctx, db) => gameTopicsByRow(rows, db),
    // Raw stored rows differ from what the session query shows: settled
    // games are compacted (fen/pgn cleared, recoverable only from
    // match_history) and match_id is stored as NULL. Publishing raw row
    // images on push would clobber the hydrated query row locally, so
    // notify only and let the query refetch hydrate the row.
    rowImage: NOTIFY_ONLY,
    reachesBehindBookmarks: (row) =>
      rowOwners(row).some((id) => id.startsWith('deleted:')) ||
      hasErasedMatchHistorySeat(row['meta']),
  },
  ...MATCH_HISTORY_TOPIC_MAP,
  chess_multiplayer_players: ownedRows,
  chess_opponent_searches: ownedRows,
  chess_multiplayer_ratings: { topics: ownerTopic },
  chess_multiplayer_setups: ownerPrivate,
  chess_multiplayer_hands: ownerPrivate,
  chess_multiplayer_hidden: SERVER_PRIVATE,
  chess_multiplayer_thinking_times: SERVER_PRIVATE,
  chess_multiplayer_reports: SERVER_PRIVATE,
  chess_multiplayer_commands: SERVER_PRIVATE,
  chess_multiplayer_device_control: {
    topics: ownerTopic,
    fallbackTopics: (ctx) => ownerTopic({}, ctx),
    rowImage: NOTIFY_ONLY,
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
