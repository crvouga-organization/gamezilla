import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { PUZZLE_MODES } from '@platform/turn-game-shared/puzzle-modes';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

test('Puzzle Modes have the same names without any game context', () => {
  function ModeNames() {
    const label = usePuzzleModeLabel();
    return (
      <>
        {PUZZLE_MODES.practice.map(label).join(', ')}
        {' / '}
        {PUZZLE_MODES.challenges.map(label).join(', ')}
      </>
    );
  }
  const view = renderWithI18n(() => <ModeNames />);
  expect(view.container.textContent).toBe(
    'Puzzle Packs, Puzzle Feed, Daily Puzzles / Puzzle Sprint, Puzzle Survival'
  );
});
