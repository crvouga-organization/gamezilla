import { assert } from '@platform/assert-shared/singleton';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import {
  matchmakingMatched,
  matchmakingRequests,
  matchmakingWaiting,
} from './tables';

// Safe at 24h: matchmaking mutations are online-only (requiresOnline: true)
// and already deduplicated for 13 months via sync_engine_known_mutations.
// Rows are only pruned lazily when the owner starts a later search.
export const REQUESTS_KEPT_MS = 86_400_000;
const FORGOTTEN_AT_ONCE = 25;

export const EARLIER_SEARCH_TABLES = [
  matchmakingRequests,
  matchmakingWaiting,
  matchmakingMatched,
].map(({ name }) => name);

export async function forgetEarlierSearches(
  tx: SqlTx,
  { ownerId, nowMs }: { readonly ownerId: string; readonly nowMs: number }
): Promise<void> {
  assert.nonEmptyString(ownerId, 'only an owner has earlier searches');
  const keptSince = new Date(nowMs - REQUESTS_KEPT_MS).toISOString();
  const earlier = await tx.query(sql<{ id: string }>`
    SELECT w.id FROM matchmaking_waiting AS w
     WHERE w.owner_id = ${ownerId} AND w.deleted_at IS NOT NULL
       AND NOT EXISTS (
             SELECT 1 FROM matchmaking_owners AS o
              WHERE o.id = w.owner_id AND o.current_id = w.id)
     ORDER BY w.id LIMIT ${FORGOTTEN_AT_ONCE}`);
  if (earlier.length === 0) return;
  const ids: readonly string[] = earlier.map(({ id }) => id);
  await Promise.all([
    tx.run(sql<void>`
      DELETE FROM matchmaking_requests
       WHERE matchmaking_requests.owner_id = ${ownerId}
         AND matchmaking_requests.created_at < ${keptSince}`),
    tx.run(sql<void>`
      DELETE FROM matchmaking_matched
       WHERE matchmaking_matched.match_id IN (
               SELECT m.match_id FROM matchmaking_matched AS m
                WHERE m.id IN (${join(ids)}))
         AND NOT EXISTS (
               SELECT 1 FROM matchmaking_matched AS member
                 JOIN matchmaking_owners AS o
                   ON o.id = member.owner_id AND o.current_id = member.id
                WHERE member.match_id = matchmaking_matched.match_id)`),
    tx.run(
      sql<void>`DELETE FROM matchmaking_waiting WHERE matchmaking_waiting.id IN (${join(ids)})`
    ),
  ]);
}
