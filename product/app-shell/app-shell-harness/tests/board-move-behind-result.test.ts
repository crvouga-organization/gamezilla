import { expect, test } from 'bun:test';
import { awaitBoardMove } from '@product/app-shell-harness/game-session-move-list';

import { finishingGame } from './finishing-game-fixture';

// regression: party-journey-misses-the-last-move-behind-the-result
test('the last move is found although the result closes the list that was just opened', async () => {
  const game = finishingGame({ resultArrives: 'while-waiting' });
  await awaitBoardMove(game.ui, 13, 1_000);
  expect(game.taps).toEqual(['board-moves', 'board-moves']);
});

test('a result that is already open is put back after the list was read', async () => {
  const game = finishingGame({ resultArrives: 'before' });
  await awaitBoardMove(game.ui, 13, 1_000);
  expect(game.taps).toEqual([
    'game-result-close',
    'board-moves',
    'game-show-result',
  ]);
});

test('a move that never comes still fails', async () => {
  const game = finishingGame({ resultArrives: 'never' });
  await expect(awaitBoardMove(game.ui, 14, 1_000)).rejects.toThrow('Timed out');
});
