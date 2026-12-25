// @io-wall-ok clock

import { SearchCommands } from '@platform/matchmaking-sql-shared/search-commands';
import sql from '@platform/sql-shared/sql';
import {
  OPPONENT_SEARCH_FORMULAS,
  OPPONENT_SEARCH_SCHEMA,
} from '@product/game-matchmaking-search-shared/search-config';
import { NEW_MULTIPLAYER_RATING } from '@product/game-matchmaking-shared/multiplayer-rating';
import { MultiplayerRatingRepository } from '@product/game-matchmaking-shared/rating-repository';
import {
  type LocalFixtureStack,
  withFixtureDatabase,
} from '@product/test-world-harness/stack-fixtures';

type Wait = {
  owner_id: string;
  id: string;
  primary_rating: number;
  formulas: unknown;
};
export async function setupRatings(
  stack: LocalFixtureStack,
  names: readonly [string, string]
) {
  return withFixtureDatabase(stack, (db) =>
    db.transaction(async (tx) => {
      const ratings = new MultiplayerRatingRepository(tx);
      const players = await tx.query(sql<{
        id: string;
        username: string;
      }>`SELECT id,username FROM profile
        WHERE username IN (${names[0]},${names[1]}) AND deleted_at IS NULL`);
      for (const [index, username] of names.entries()) {
        const profile = players.find((player) => player.username === username);
        if (!profile) throw Error('Missing local player ' + username);
        await ratings.write(
          profile.id,
          'blitz',
          { ...NEW_MULTIPLAYER_RATING, rating: 1000 + 50 * index },
          Date.now()
        );
      }
    })
  );
}
export function waitingRatings(stack: LocalFixtureStack) {
  return withFixtureDatabase(stack, (db) =>
    db.query(
      sql<Wait>`SELECT id,owner_id,primary_rating,formulas FROM matchmaking_waiting WHERE deleted_at IS NULL ORDER BY primary_rating`
    )
  );
}
export async function changeWait(
  stack: LocalFixtureStack,
  wait: Wait,
  change: { points: number; requestId: string }
) {
  return withFixtureDatabase(stack, (db) =>
    db.transaction(async (tx) => {
      const commands = new SearchCommands(tx, {
        now: () => Date.now(),
        schema: OPPONENT_SEARCH_SCHEMA,
      });
      const request = {
        ownerId: wait.owner_id,
        participantId: wait.id,
        requestId: change.requestId,
      };
      const radius = {
        baseRadius: change.points,
        maxRadius: change.points,
        radiusGrowthPerSecond: 0,
      };
      const result = await commands.change(request, {
        formulas: OPPONENT_SEARCH_FORMULAS.map((f) => ({ ...f, radius })),
      });
      return result.updated;
    })
  );
}
