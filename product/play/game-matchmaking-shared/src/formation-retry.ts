import { insertOutboxEvent } from '@platform/outbox-shared/outbox';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { GAME_PLATFORM_NAMESPACE } from './durable-names';
import { OpponentRetryDue } from './opponent-requested';

const FORMATION_RETRY_MS = 5_000;

export const FORMATION_RETRY_EVENT_PREFIX = `${GAME_PLATFORM_NAMESPACE}.opponent-requested:retry:`;

export const FORMATION_WAITING_LIMIT = 8;

type WaitingSearchRow = {
  readonly id: string;
  readonly owner_id: string;
};

export function readWaitingSearches(tx: SqlTx): Promise<WaitingSearchRow[]> {
  return tx.query(sql<WaitingSearchRow>`SELECT w.id, w.owner_id
    FROM matchmaking_waiting AS w JOIN matchmaking_owners AS o ON o.id = w.owner_id
    JOIN chess_opponent_searches AS s ON s.owner_id = w.owner_id AND s.search_id = w.id
    WHERE w.deleted_at IS NULL AND o.deleted_at IS NULL AND s.deleted_at IS NULL
      AND o.available = ${true} AND o.current_id = w.id ORDER BY w.joined_at DESC, w.id ASC, o.id ASC, s.id ASC LIMIT ${FORMATION_WAITING_LIMIT}`);
}

export async function scheduleFormationRetryFor(
  tx: SqlTx,
  nowMs: number,
  waiting: readonly WaitingSearchRow[]
): Promise<readonly string[]> {
  const first = waiting[0];
  if (first === undefined) return [];
  const at = nowMs + FORMATION_RETRY_MS;
  await insertOutboxEvent(tx, {
    id: `${FORMATION_RETRY_EVENT_PREFIX}${String(Math.floor(at / FORMATION_RETRY_MS))}`,
    message: OpponentRetryDue({ ownerId: first.owner_id }),
    nowIso: new Date(nowMs).toISOString(),
    availableAt: new Date(at),
  });
  return waiting.map((search) => search.id);
}

export async function scheduleFormationRetry(
  tx: SqlTx,
  nowMs: number
): Promise<readonly string[]> {
  return scheduleFormationRetryFor(tx, nowMs, await readWaitingSearches(tx));
}
