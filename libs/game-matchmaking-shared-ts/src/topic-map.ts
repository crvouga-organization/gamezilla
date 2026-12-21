import type {
  TopicMap,
  TopicMapEntry,
} from '@pkgs/sync-engine-shared-ts/topic-map';
import {
  multiplayerTopics,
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

const ownedRows: TopicMapEntry = {
  topics(row, ctx, db) {
    return multiplayerTopics([String(row['owner_id'] ?? ctx.actorId)], db);
  },
  topicsByRow(rows, ctx, db) {
    return multiplayerTopicsByRow(
      rows.map((row) => [String(row['owner_id'] ?? ctx.actorId)]),
      db
    );
  },
};

export const MULTIPLAYER_TOPIC_MAP = {
  chess_multiplayer_games: {
    topics(row, _ctx, db) {
      const owners = rowOwners(row);
      if (owners.length === 0 && typeof row['id'] === 'string') {
        return multiplayerTopicsForGameId(row['id'], db);
      }
      return multiplayerTopics(owners, db);
    },
    topicsByRow(rows, _ctx, db) {
      if (
        rows.length === 1 &&
        rows[0] !== undefined &&
        rowOwners(rows[0]).length === 0 &&
        typeof rows[0]['id'] === 'string'
      ) {
        return multiplayerTopicsForGameId(rows[0]['id'], db).then((topics) => [
          topics,
        ]);
      }
      return multiplayerTopicsByRow(
        rows.map((row) => rowOwners(row)),
        db
      );
    },
  },
  chess_multiplayer_players: ownedRows,
  chess_opponent_searches: ownedRows,
  chess_multiplayer_ratings: {
    topics(row, ctx) {
      return [`user:${String(row['owner_id'] ?? ctx.actorId)}`];
    },
  },
  chess_multiplayer_setups: {
    topics(row, ctx) {
      return [`user:${String(row['owner_id'] ?? ctx.actorId)}`];
    },
    rowImage: { publish: () => false },
  },
  chess_multiplayer_hands: {
    topics(row, ctx) {
      return [`user:${String(row['owner_id'] ?? ctx.actorId)}`];
    },
    rowImage: { publish: () => false },
  },
  chess_multiplayer_hidden: {
    topics() {
      return [];
    },
    rowImage: { publish: () => false },
  },
  chess_multiplayer_commands: {
    topics(row, ctx) {
      return [`user:${String(row['owner_id'] ?? ctx.actorId)}`];
    },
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
