import { expect, test } from 'bun:test';
import { assertPuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { GAME_PUZZLE_PACKS } from '@product/game-plugins-shared/game-puzzle-packs';

const REPLAY_EVERY_SEEDED_WITNESS_MS = 60_000;

for (const { gameId, packs } of GAME_PUZZLE_PACKS) {
  test(
    `${gameId} completes every seeded puzzle from its published position`,
    async () => {
      const definition = GAME_DEFINITIONS.find((game) => game.id === gameId);
      await definition?.turnGame?.rules.prepare?.();
      const content = definition?.puzzleContent;
      if (content === undefined)
        throw new Error(`${gameId} seeds packs but has no puzzle content`);
      expect(packs.length).toBeGreaterThan(0);
      assertPuzzleContent(gameId, content, packs);
    },
    REPLAY_EVERY_SEEDED_WITNESS_MS
  );
}
