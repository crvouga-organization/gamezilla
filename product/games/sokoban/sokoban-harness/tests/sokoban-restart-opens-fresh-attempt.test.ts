import { expect, test } from 'bun:test';
import {
  moveSokobanWorker,
  playOwnSokobanBoard,
  restartSokobanPuzzle,
  shownPlay,
} from '@product/sokoban-harness/sokoban-play';
import { playView } from '@product/sokoban-harness/sokoban-screen';
import { SOKOBAN_TARGET } from '@product/sokoban-harness/sokoban-system';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { screen } from '@solidjs/testing-library';

// regression: puzzle-restart-leaves-earlier-attempt-on-board
test('confirming a restart puts the fresh attempt on the board with toast feedback and no success modal', async () => {
  await using run = await SOKOBAN_TARGET.open(exampleSetup('9b4e1d7c2a6f3058'));
  await run.apply(playOwnSokobanBoard, 'alice:phone', [
    ['', 'A', 'B', 'C', 'D', 'E'],
    ['1', 'worker', 'floor', 'floor', 'crate', 'goal'],
  ]);
  const shownAttempt = () =>
    run.read((s) =>
      playView(s, 'alice:phone')
        .getByTestId('content-attempt')
        .getAttribute('data-attemptid')
    );
  const shownMoves = () => run.read((s) => shownPlay(s, 'alice:phone').moves);
  const shownBoard = () =>
    run.read((s) => playView(s, 'alice:phone').getByTestId('sokoban-board'));
  await run.apply(moveSokobanWorker, 'alice:phone', 'right');
  expect(await shownMoves()).toBe(1);
  const earlier = await shownAttempt();
  const earlierBoard = await shownBoard();
  await run.apply(restartSokobanPuzzle, 'alice:phone');
  expect(await shownAttempt()).not.toBe(earlier);
  expect(await shownMoves()).toBe(0);
  expect((await shownBoard()) === earlierBoard).toBe(false);
  expect(
    await run.read(() => screen.queryByTestId('toast')?.textContent)
  ).toContain('New attempt saved');
  expect(
    await run.read(() => screen.queryByRole('button', { name: 'Done' }))
  ).toBeNull();
});
