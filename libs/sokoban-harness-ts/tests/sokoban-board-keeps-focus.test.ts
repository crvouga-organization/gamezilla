import { expect, test } from 'bun:test';
import {
  moveSokobanWorker,
  playOwnSokobanBoard,
  shownPlay,
} from '@libs/sokoban-harness-ts/sokoban-play';
import { focusSokobanBoard } from '@libs/sokoban-harness-ts/sokoban-review';
import { playView } from '@libs/sokoban-harness-ts/sokoban-screen';
import { SOKOBAN_TARGET } from '@libs/sokoban-harness-ts/sokoban-system';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';

// regression: puzzle-board-loses-focus-after-saved-move
test('the board keeps keyboard focus after a saved move, so the next key steers', async () => {
  await using run = await SOKOBAN_TARGET.open(exampleSetup('5c1f0b7a9d3e2f46'));
  await run.apply(playOwnSokobanBoard, 'alice:phone', [
    ['', 'A', 'B', 'C', 'D', 'E'],
    ['1', 'worker', 'floor', 'floor', 'crate', 'goal'],
  ]);
  const shownBoard = () =>
    run.read((s) => playView(s, 'alice:phone').getByTestId('sokoban-board'));
  const board = await shownBoard();
  await run.apply(focusSokobanBoard, 'alice:phone');
  expect(document.activeElement === board).toBe(true);
  for (const moves of [1, 2]) {
    await run.apply(moveSokobanWorker, 'alice:phone', 'right');
    expect((await shownBoard()) === board).toBe(true);
    expect(document.activeElement === board).toBe(true);
    expect(await run.read((s) => shownPlay(s, 'alice:phone').moves)).toBe(
      moves
    );
  }
});
