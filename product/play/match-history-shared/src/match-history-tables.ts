import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

export const MATCH_HISTORY_DOMAIN = 'match_history';

const META_ERASED_MASK = 0x3c0000000n;
const META_FRIEND_SPACE_MASK = 0x10000000n;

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

function isFriendSpaceMatchHistory(raw: unknown): boolean {
  const packed = toNonNegativeBigInt(raw);
  return packed !== null && (packed & META_FRIEND_SPACE_MASK) !== 0n;
}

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
  match_history: {
    topics: (row) =>
      isFriendSpaceMatchHistory(row['meta']) &&
      !hasErasedMatchHistorySeat(row['meta'])
        ? []
        : matchHistorySeatIdsForMeta(row).map(
            (person) => `user:${person}` as const
          ),
    reachesBehindBookmarks: (row) => hasErasedMatchHistorySeat(row['meta']),
  },
  match_history_extra_seats: {
    topics: (row) =>
      typeof row['owner_id'] === 'string' && row['owner_id'].length > 0
        ? [`user:${row['owner_id']}` as const]
        : [],
  },
  match_history_spaces: {
    topics: (row, _ctx, db) => spaceMatchTopics(row, db),
  },
} satisfies TopicMap;
