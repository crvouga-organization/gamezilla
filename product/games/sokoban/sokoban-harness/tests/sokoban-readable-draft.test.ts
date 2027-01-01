import { expect, test } from 'bun:test';
import { sokobanGameClient } from '@product/sokoban-client/sokoban-game-client';
import { initialSokobanDefinition } from '@product/sokoban-shared/sokoban-board-edits';

test('the Sokoban editor accepts unfinished rooms and recovers damaged files', () => {
  const authoring = sokobanGameClient.puzzlePacks.authoring;
  const unfinished = JSON.stringify({
    format: 1,
    rows: ['######', '#    #', '# $..#', '#    #', '######'],
  });
  expect(authoring?.editable?.(initialSokobanDefinition())).toBe(true);
  expect(authoring?.editable?.(unfinished)).toBe(true);
  expect(authoring?.readable?.(unfinished)).toBe(false);
  expect(authoring?.editable?.('not a board')).toBe(false);
  expect(authoring?.editable?.(JSON.stringify({ format: 1, rows: [] }))).toBe(
    false
  );
});

// regression: sokoban-unreadable-draft-offers-playtest
test('an unreadable Sokoban draft is not offered for playtest', () => {
  const readable = sokobanGameClient.puzzlePacks.authoring?.readable;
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
