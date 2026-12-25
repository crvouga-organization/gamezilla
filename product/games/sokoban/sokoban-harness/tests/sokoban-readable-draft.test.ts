import { expect, test } from 'bun:test';
import { sokobanGameClient } from '@product/sokoban-client/sokoban-game-client';
import { initialSokobanDefinition } from '@product/sokoban-shared/sokoban-board-edits';

// regression: sokoban-unreadable-draft-offers-playtest
test('an unreadable Sokoban draft is not offered for playtest', () => {
  const readable = sokobanGameClient.puzzleContent.authoring?.readable;
  expect(readable).toBeDefined();
  expect(readable?.(initialSokobanDefinition())).toBe(true);
  expect(readable?.('not a board')).toBe(false);
  expect(readable?.(JSON.stringify({ format: 1, rows: [] }))).toBe(false);
  // regression: sokoban-unplayable-draft-offers-playtest
  expect(
    readable?.(
      JSON.stringify({
        format: 1,
        rows: ['######', '#    #', '# $..#', '#    #', '######'],
      })
    )
  ).toBe(false);
});
