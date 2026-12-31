import { expect, test } from 'bun:test';
import { awaitBoardMove } from '@product/app-shell-harness/game-session-move-list';

import { finishingGame } from './finishing-game-fixture';

// regression: party-journey-misses-the-last-move-behind-the-result
test.each(['dialog', 'button'] as const)(
  'the last move is found although the game ends and closes the list, with the result as a %s',
  async (shows) => {
    const game = finishingGame({ at: 'while-waiting', shows });
    await awaitBoardMove(game.ui, 13, 1_000);
    expect(game.taps.filter((id) => id === 'board-moves')).toHaveLength(2);
  }
);

test('a result that opens under the tap is closed first and put back afterwards', async () => {
  const game = finishingGame({ at: 'while-tapping', shows: 'dialog' });
  await awaitBoardMove(game.ui, 13, 1_000);
  expect(game.taps).toEqual([
    'game-result-close',
    'board-moves',
    'game-show-result',
  ]);
});

test('a result that is already open is put back after the list was read', async () => {
  const game = finishingGame({ at: 'before', shows: 'dialog' });
  await awaitBoardMove(game.ui, 13, 1_000);
  expect(game.taps).toEqual([
    'game-result-close',
    'board-moves',
    'game-show-result',
  ]);
});

test('a move that never comes still fails', async () => {
  const game = finishingGame({ at: 'never', shows: 'button' });
  await expect(awaitBoardMove(game.ui, 14, 1_000)).rejects.toThrow('Timed out');
});
