import { expect, test } from 'bun:test';
import {
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  MULTIPLAYER_TABLES,
  opponentSearches,
} from '@product/game-matchmaking-shared/multiplayer-tables';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';

// regression: stale-opponent-search-cannot-stop
test('Stop clears an orphaned waiting search and preserves a newer search', async () => {
  const deviceControl = MULTIPLAYER_TABLES.filter(
    (table) => table.name === 'chess_multiplayer_device_control'
  );
  const db = await openConformanceDb([
    opponentSearches,
    ...deviceControl,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  const env = mutationEnvFor('guest', CASE_NOW_MS);
  const control = { clientId: 'phone', token: 'old-token' };
  const stop = (searchId: string) =>
    db.transaction(async (tx) => {
      const wrapped = wrapMutationDb(tx, env);
      await stopFindingOpponentMutation.run(
        { tx: wrapped.tx, env },
        { searchId, requestId: searchId, spaceControl: control }
      );
      return wrapped.getCapture();
    });
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_device_control
      (id, owner_id, client_id, token_hash, epoch)
      VALUES (${env.actorId}, ${env.actorId}, ${control.clientId}, ${await hashControlToken(control.token)}, 1)`);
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
