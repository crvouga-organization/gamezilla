import { expect, test } from 'bun:test';
import {
  moveSokobanWorker,
  playOwnSokobanBoard,
  shownPlay,
} from '@product/sokoban-harness/sokoban-play';
import { closeSokobanResult } from '@product/sokoban-harness/sokoban-review';
import { playView } from '@product/sokoban-harness/sokoban-screen';
import { SOKOBAN_TARGET } from '@product/sokoban-harness/sokoban-system';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';

const BOB = 'bob:phone';

test('shownPlay reads the active progress button while the solved dialog covers the board controls', async () => {
  await using run = await SOKOBAN_TARGET.open(exampleSetup('a4e91c7d3b208f56'));
  await run.apply(playOwnSokobanBoard, BOB, [
    ['', 'A', 'B', 'C', 'D', 'E'],
    ['1', 'goal', 'crate', 'floor', 'worker', 'floor'],
  ]);
  await run.apply(moveSokobanWorker, BOB, 'left');
  await run.apply(moveSokobanWorker, BOB, 'left');

  expect(await run.read((s) => shownPlay(s, BOB))).toEqual({
    moves: 2,
    pushes: 1,
    complete: true,
  });

  await run.until(
    (s) => playView(s, BOB).queryByTestId('puzzle-solved') !== null,
    { pred: Boolean, maxMs: 5000 }
  );

  expect(
    await run.read(
      (s) => playView(s, BOB).queryAllByTestId('content-open-progress').length
    )
  ).toBe(2);
  expect(await run.read((s) => shownPlay(s, BOB))).toEqual({
    moves: 2,
    pushes: 1,
    complete: true,
  });

  await run.apply(closeSokobanResult, BOB);
  expect(
    await run.read(
      (s) => playView(s, BOB).queryAllByTestId('content-open-progress').length
    )
  ).toBe(1);
  expect(await run.read((s) => shownPlay(s, BOB))).toEqual({
    moves: 2,
    pushes: 1,
    complete: true,
  });
});
