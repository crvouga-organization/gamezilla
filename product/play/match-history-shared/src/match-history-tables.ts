import { defineTable } from '@platform/db-schema-shared/define-table';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

export const MATCH_HISTORY_DOMAIN = 'match_history';

export const MATCH_HISTORY_GAME_KINDS = [
  'unknown',
  'chess',
  'chess960',
  'king-of-the-hill',
  'three-check',
  'quoridor',
  'quoridor-four',
  'hearts',
  'battleship',
  'connect-four',
  'word-tiles',
  'pong',
  'light-cycles',
  'numberlink',
  'sokoban',
  'custom',
] as const;

const META_ERASED_MASK = 0x3c0000000n;

function toNonNegativeBigInt(raw: unknown): bigint | null {
  if (typeof raw === 'bigint') return raw >= 0n ? raw : null;
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 0 ? BigInt(raw) : null;
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw)) return BigInt(raw);
  return null;
}

export function hasErasedMatchHistorySeat(raw: unknown): boolean {
  const packed = toNonNegativeBigInt(raw);
  return packed !== null && (packed & META_ERASED_MASK) !== 0n;
}

export function matchHistoryGameKindCode(
  gameId: string | null | undefined
): number {
  const index = MATCH_HISTORY_GAME_KINDS.findIndex((kind) => kind === gameId);
  return index >= 0 ? index : 0;
}

export const matchHistory = defineTable({
  domain: MATCH_HISTORY_DOMAIN,
  name: 'match_history',
  columns: {
    white_id: 'text',
    black_id: 'text',
    rematch_of: 'text',
    meta: 'integer',
    ratings: 'integer',
    payload: 'text',
  },
  indexes: [
    ['white_id', 'created_at'],
    ['black_id', 'created_at'],
  ],
});

export const matchHistoryExtraSeats = defineTable({
  domain: MATCH_HISTORY_DOMAIN,
  name: 'match_history_extra_seats',
  columns: {
    match_id: 'text',
    owner_id: 'text',
    seat: 'integer',
    ended_at: 'timestamp',
  },
  uniqueIndexes: [['match_id', 'seat']],
  indexes: [['owner_id', 'ended_at']],
});

export const matchHistorySpaces = defineTable({
  domain: MATCH_HISTORY_DOMAIN,
  name: 'match_history_spaces',
  columns: {
    match_id: 'text',
    space_id: 'text',
    ended_at: 'timestamp',
  },
  uniqueIndexes: ['match_id'],
  indexes: [['space_id', 'ended_at']],
});

export const MATCH_HISTORY_TABLES = [
  matchHistory,
  matchHistoryExtraSeats,
  matchHistorySpaces,
] as const;

function matchHistorySeatIdsForMeta(
  row: Readonly<Record<string, unknown>>
): string[] {
  const out: string[] = [];
  for (const key of ['white_id', 'black_id', 'owner_id']) {
    const value = row[key];
    if (typeof value === 'string' && value.length > 0) out.push(value);
  }
  return out;
}

async function spaceMatchTopics(
  row: Readonly<Record<string, unknown>>,
  db?: MutationDb
): Promise<readonly (`room:${string}` | `user:${string}`)[]> {
  const topics = new Set<`room:${string}` | `user:${string}`>();
  if (typeof row['space_id'] === 'string' && row['space_id'].length > 0) {
    topics.add(`room:${row['space_id']}`);
  }
  const matchId = row['match_id'];
  if (db !== undefined && typeof matchId === 'string' && matchId.length > 0) {
    const seats = await db.query(sql<Record<string, unknown>>`
      SELECT mh.white_id, mh.black_id, es.owner_id
      FROM match_history AS mh
      LEFT JOIN match_history_extra_seats AS es ON es.match_id = mh.id
      WHERE mh.id = ${matchId}`);
    for (const seat of seats) {
      for (const person of matchHistorySeatIdsForMeta(seat)) {
        topics.add(`user:${person}`);
      }
    }
  }
  return [...topics];
}

export const MATCH_HISTORY_TOPIC_MAP = {
  [matchHistory.name]: {
    topics: (row) =>
      matchHistorySeatIdsForMeta(row).map(
        (person) => `user:${person}` as const
      ),
    reachesBehindBookmarks: (row) => hasErasedMatchHistorySeat(row['meta']),
  },
  [matchHistoryExtraSeats.name]: {
    topics: (row) =>
      typeof row['owner_id'] === 'string' && row['owner_id'].length > 0
        ? [`user:${row['owner_id']}` as const]
        : [],
  },
  [matchHistorySpaces.name]: {
    topics: (row, _ctx, db) => spaceMatchTopics(row, db),
  },
} satisfies TopicMap;
