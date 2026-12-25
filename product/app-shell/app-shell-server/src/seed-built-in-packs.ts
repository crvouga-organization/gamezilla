import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { GAME_PUZZLE_PACKS } from '@product/game-plugins-shared/game-puzzle-packs';
import {
  type BuiltInPackSet,
  SeedBuiltInPacks,
} from '@product/puzzle-catalogue-server/seed-built-in-packs';

export function builtInPackSets(): readonly BuiltInPackSet[] {
  return GAME_PUZZLE_PACKS.map(({ gameId, packs }) => {
    const game = GAME_DEFINITIONS.find((entry) => entry.id === gameId);
    const rulesVersion =
      game !== undefined && 'puzzleContent' in game
        ? game.puzzleContent?.rulesVersion
        : undefined;
    assert.ok(
      rulesVersion !== undefined,
      'seed:puzzle-packs: a game with packs registers puzzle content',
      { gameId }
    );
    return { gameId, rulesVersion, packs };
  });
}

export async function seedBuiltInPacks(args: {
  readonly sqlClient: SqlClient;
  readonly logger: Logger;
  readonly clock: Clock;
}): Promise<void> {
  const summaries = await new SeedBuiltInPacks(args.sqlClient, {
    clock: args.clock,
    logger: args.logger,
    pubsub: null,
  }).run(builtInPackSets());
  args.logger.info('platform puzzle packs seeded', { summaries });
}
