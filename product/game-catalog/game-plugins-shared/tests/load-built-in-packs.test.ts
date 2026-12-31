import { expect, test } from 'bun:test';
import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { GAME_PUZZLE_PACKS } from '@product/game-plugins-shared/game-puzzle-packs';
import { loadBuiltInPacks } from '@product/game-plugins-shared/load-built-in-packs';

test('the app loads the same packs a release puts in the database', async () => {
  const shipped = new Map<string, readonly BundledPuzzlePack[]>(
    GAME_PUZZLE_PACKS.map(({ gameId, packs }) => [gameId, packs])
  );
  expect(shipped.size).toBeGreaterThan(0);
  for (const game of GAME_DEFINITIONS) {
    const packs = shipped.get(game.id);
    const loaded = await loadBuiltInPacks(game.id);
    expect(loaded?.packs).toBe(packs);
    expect(loaded?.rulesVersion).toBe(
      packs && 'puzzlePacks' in game
        ? game.puzzlePacks?.rulesVersion
        : undefined
    );
  }
});
