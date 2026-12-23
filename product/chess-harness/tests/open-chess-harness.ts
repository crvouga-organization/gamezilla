import { seedChessPuzzlesForHarness } from '@product/chess-puzzle-harness/chess-harness-seed';
import {
  HARNESS_CHESS_FEED_POOL_KEY,
  seedHarnessChessPuzzles,
} from '@product/chess-puzzle-harness/seed-harness-chess-puzzles';
import { CHESS_HARNESS_GAME } from '@product/chess-harness/chess-harness-game';
import { CHESS_HARNESS_SLICE } from '@product/chess-harness/chess-harness-slice';
import { gameSystem } from '@product/game-session-harness/game-system';
import type { OpenHarnessOptions } from '@product/app-harness/mode';
import type { OpenHarness } from '@product/app-harness/open-harness';
import { openHarness as openSystemHarness } from '@product/app-harness/open-harness';

const CHESS_SYSTEM = gameSystem('chess', [CHESS_HARNESS_GAME]);

export const CHESS_SPEC_SYSTEM = gameSystem('chess', [CHESS_HARNESS_GAME], {
  slices: [
    {
      ...CHESS_HARNESS_SLICE,
      seedServer: async (sqlClient) => {
        await seedChessPuzzlesForHarness(sqlClient);
        await seedHarnessChessPuzzles({
          sqlClient,
          loadFileKey: HARNESS_CHESS_FEED_POOL_KEY,
        });
      },
    },
  ],
});

export function openHarness(
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return openSystemHarness(CHESS_SYSTEM, options);
}
