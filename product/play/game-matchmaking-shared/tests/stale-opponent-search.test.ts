import { expect, test } from 'bun:test';
import { opponentSearches } from '@product/game-matchmaking-shared/multiplayer-tables';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import {
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';

// regression: stale-opponent-search-cannot-stop
test('Stop clears an orphaned waiting search and preserves a newer search', async () => {
  const db = await openConformanceDb([
    opponentSearches,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  const env = mutationEnvFor('guest', CASE_NOW_MS);
  const stop = (searchId: string) =>
    db.transaction(async (tx) => {
      const wrapped = wrapMutationDb(tx, env);
      await stopFindingOpponentMutation.run(
        { tx: wrapped.tx, env },
        { searchId, requestId: searchId }
      );
      return wrapped.getCapture();
    });
  try {
    await db.run(sql`INSERT INTO chess_opponent_searches
      (id, owner_id, search_id, standing, time_control, joined_at_ms)
      VALUES (${env.actorId}, ${env.actorId}, 'old', 'waiting', 'connect-four/10+5', ${CASE_NOW_MS - 3244197 * 1000})`);
    await expect(stop('other')).rejects.toThrow('no opponent search');
    const capture = await stop('old');
    expect(
      capture.images['chess_opponent_searches']?.map((row) => row['standing'])
    ).toEqual(['ended']);
    expect(
      await db.query(
        sql<{
          standing: string;
        }>`SELECT standing FROM chess_opponent_searches WHERE owner_id = ${env.actorId}`
      )
    ).toEqual([{ standing: 'ended' }]);
  } finally {
    await db.disconnect();
  }
});
