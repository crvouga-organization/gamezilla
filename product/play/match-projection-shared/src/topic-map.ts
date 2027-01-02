import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { NOTIFY_ONLY } from '@platform/sync-engine-shared/row-image-guard';
import {
  SERVER_PRIVATE,
  type TopicMap,
  type TopicMapCtx,
  type TopicMapEntry,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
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
import type { projectSettledGameRow } from './settled-game-projection';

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

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

const SETTLED_GAME_PROJECTION: {
  current?: typeof projectSettledGameRow | undefined;
} = {};

export function registerSettledGameProjection(
  project: typeof projectSettledGameRow
): void {
  SETTLED_GAME_PROJECTION.current = project;
}

function projectChessMultiplayerGameRow(
  row: QueryRow,
  _ctx: TopicMapCtx,
  allRows: Readonly<Record<string, readonly QueryRow[]>>
): QueryRow | null {
  const id = nonEmptyText(row['id']);
  if (id === undefined) return null;
  const matchId = nonEmptyText(row['match_id']) ?? id;
  if (row['outcome'] === 'ongoing') {
    if (nonEmptyText(row['fen']) === undefined) return null;
    return row['match_id'] === matchId ? row : { ...row, match_id: matchId };
  }
  const mhRow = allRows['match_history']?.find((mh) => mh['id'] === id);
  const projectSettled = SETTLED_GAME_PROJECTION.current;
  return mhRow === undefined || projectSettled === undefined
    ? null
    : projectSettled(row, matchId, mhRow);
}

export const MULTIPLAYER_TOPIC_MAP = {
  chess_multiplayer_games: {
    topics: (row, _ctx, db) => gameTopics(row, db),
    topicsByRow: (rows, _ctx, db) => gameTopicsByRow(rows, db),
    rowImage: { project: projectChessMultiplayerGameRow },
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
