import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { NOTIFY_ONLY } from '@platform/sync-engine-shared/row-image-guard';
import {
  SERVER_PRIVATE,
  type TopicMap,
  type TopicMapCtx,
  type TopicMapEntry,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { getLoadedChessHistoryCodec } from '@product/match-history-shared/match-history-codec-registry';
import {
  hasMatchHistoryBinaryFlag,
  MATCH_HISTORY_META,
} from '@product/match-history-shared/match-history-meta';
import { decodeUnionSessionGameRow } from '@product/match-history-shared/match-history-sql';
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

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function projectSettledGameRow(
  row: QueryRow,
  matchId: string,
  mhRow: QueryRow
): QueryRow | null {
  const meta = mhRow['meta'];
  if (MATCH_HISTORY_META.unpack(meta) === null) return null;
  const needsChess = hasMatchHistoryBinaryFlag(meta);
  const codec = needsChess ? getLoadedChessHistoryCodec() : undefined;
  if (needsChess && codec === undefined) return null;
  return decodeUnionSessionGameRow(
    {
      ...row,
      match_id: matchId,
      white_id: mhRow['white_id'] ?? row['white_id'],
      black_id: mhRow['black_id'] ?? row['black_id'],
      fen: row['fen'] ?? '',
      pgn: row['pgn'] ?? '',
      revision: row['revision'] ?? 0,
      turn: row['turn'] ?? '',
      reason: row['reason'] ?? '',
      draw_offer_by: row['draw_offer_by'] ?? '',
      rematch_offer_by: row['rematch_offer_by'] ?? '',
      mh_m: meta,
      mh_r: mhRow['ratings'] ?? null,
      mh_p: mhRow['payload'] ?? null,
      mh_begun: 1,
    },
    codec
  );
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
  return mhRow === undefined
    ? null
    : projectSettledGameRow(row, matchId, mhRow);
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
