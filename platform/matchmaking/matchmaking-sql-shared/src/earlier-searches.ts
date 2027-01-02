import { assert } from '@platform/assert-shared/singleton';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import {
  matchmakingMatched,
  matchmakingRequests,
  matchmakingWaiting,
} from './tables';

export const REQUESTS_KEPT_MS = 86_400_000;
const FORGOTTEN_AT_ONCE = 25;

export const EARLIER_SEARCH_TABLES = [
  matchmakingRequests,
  matchmakingWaiting,
  matchmakingMatched,
].map(({ name }) => name);

export async function readEarlierSearchIds(
  tx: SqlTx,
  ownerId: string
): Promise<readonly string[]> {
  assert.nonEmptyString(ownerId, 'only an owner has earlier searches');
  const earlier = await tx.query(sql<{ id: string }>`
    SELECT w.id FROM matchmaking_waiting AS w
     WHERE w.owner_id = ${ownerId} AND w.deleted_at IS NOT NULL
       AND NOT EXISTS (
             SELECT 1 FROM matchmaking_owners AS o
              WHERE o.id = w.owner_id AND o.current_id = w.id)
     ORDER BY w.id LIMIT ${FORGOTTEN_AT_ONCE}`);
  return earlier.map(({ id }) => id);
}

export async function deleteEarlierSearches(
  tx: SqlTx,
  {
    ownerId,
    nowMs,
    ids,
  }: {
    readonly ownerId: string;
    readonly nowMs: number;
    readonly ids: readonly string[];
  }
): Promise<void> {
  assert.nonEmptyString(ownerId, 'only an owner has earlier searches');
  if (ids.length === 0) return;
  const keptSince = new Date(nowMs - REQUESTS_KEPT_MS).toISOString();
  await Promise.all([
    tx.run(sql<void>`
      DELETE FROM matchmaking_requests
       WHERE matchmaking_requests.owner_id = ${ownerId}
         AND matchmaking_requests.created_at < ${keptSince}`),
    tx.run(sql<void>`
      DELETE FROM matchmaking_matched
       WHERE matchmaking_matched.match_id IN (
               SELECT m.match_id FROM matchmaking_matched AS m
                WHERE m.id IN (${join(ids.map((id) => id))}))
         AND NOT EXISTS (
               SELECT 1 FROM matchmaking_matched AS member
                 JOIN matchmaking_owners AS o
                   ON o.id = member.owner_id AND o.current_id = member.id
                WHERE member.match_id = matchmaking_matched.match_id)`),
    tx.run(
      sql<void>`DELETE FROM matchmaking_waiting WHERE matchmaking_waiting.id IN (${join(ids.map((id) => id))})`
    ),
  ]);
}

export async function forgetEarlierSearches(
  tx: SqlTx,
  { ownerId, nowMs }: { readonly ownerId: string; readonly nowMs: number }
): Promise<void> {
  const ids = await readEarlierSearchIds(tx, ownerId);
  await deleteEarlierSearches(tx, { ownerId, nowMs, ids });
}
