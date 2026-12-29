import { expect, test } from 'bun:test';
import {
  openNamedChessPuzzle,
  playUntilSolved,
} from '@product/chess-puzzle-harness/chess-actions';
import {
  ingestChessPuzzleCsv,
  readLocalPuzzleRow,
  readServerPuzzles,
} from '@product/chess-puzzle-harness/chess-puzzle-data';
import { NAMED_PUZZLES } from '@product/chess-puzzle-harness/puzzle-fixtures';
import { preparePuzzleModelPool } from '@product/chess-puzzle-harness/puzzle-model-pool';
import { CHESS_GAME_ID } from '@product/chess-root-harness/chess-playable';
import {
  openPuzzleLink,
  puzzleLinkTo,
} from '@product/game-session-harness/puzzle-link';
import {
  isPuzzleSolved,
  readPuzzleOnBoard,
} from '@product/game-session-harness/puzzle-probe';
import { retireCataloguePuzzle } from '@product/game-session-harness/puzzle-records';
import { openPuzzleFeed } from '@product/game-session-harness/puzzle-screen';
import { startSpace } from '@product/spaces-harness/space-actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-chess-harness';
import { ASSISTANT_PUZZLES } from './steps/assistant-fixtures';

// regression: puzzle-catalog-fixtures-withhold-push
test('an open puzzle pool receives newly ingested rows and retirement tombstones', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(openPuzzleFeed, 'alice', CHESS_GAME_ID);
  const puzzle = NAMED_PUZZLES.twoRookClearance;
  await s.apply(ingestChessPuzzleCsv, puzzle.csv);
  expect(
    (await s.read(readServerPuzzles)).some((row) => row.id === puzzle.id)
  ).toBe(true);
  await s.until((world) => readLocalPuzzleRow(world, 'alice', puzzle.id), {
    maxMs: 20_000,
    pred: (row) => row !== null && !row.deleted,
  });
  await s.apply(retireCataloguePuzzle, puzzle.id);
  const retired = await s.until(
    (world) => readLocalPuzzleRow(world, 'alice', puzzle.id),
    {
      maxMs: 20_000,
      pred: (row) => row?.deleted === true,
    }
  );
  expect(retired?.deleted).toBe(true);
}, 120_000);

// regression: repeated-chess-model-pool-loses-puzzles
test('repeated puzzle assistant scenarios restore all three puzzles on a shared catalogue', async () => {
  await using s = await openHarness();
  await s.apply(preparePuzzleModelPool);
  await s.apply(retireCataloguePuzzle, '002X3');
  await s.apply(preparePuzzleModelPool);
  expect((await s.read(readServerPuzzles)).map((row) => row.id)).toEqual([
    '002X3',
    '007mr',
    '01Xbe',
  ]);
});

// regression: chess-inspection-help-puzzle-drag
// regression: chess-named-puzzle-already-on-board
test('opening the four-move mate already on the board keeps its attempt playable', async () => {
  await using s = await openHarness();
  const actor = 'alice';
  const puzzle = NAMED_PUZZLES.fourMoveMateInTwo;
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(openPuzzleFeed, actor, CHESS_GAME_ID);
  await s.apply(openPuzzleLink, actor, puzzleLinkTo(puzzle.id));
  await s.until((world) => readPuzzleOnBoard(world, actor), {
    maxMs: 20_000,
    pred: (id) => id === puzzle.id,
  });
  await s.apply(openNamedChessPuzzle, actor, puzzle.id);
  expect(await s.read(readPuzzleOnBoard, actor)).toBe('01Xbe');
  await s.apply(playUntilSolved, actor);
  await s.until((world) => isPuzzleSolved(world, actor), { maxMs: 15_000 });
}, 120_000);

// regression: named-chess-puzzle-shared-theme
test('named puzzles stay selectable when three positions share the fork theme', async () => {
  await using s = await openHarness();
  const actor = 'alice';
  const { fork, falseFork } = ASSISTANT_PUZZLES;
  for (const puzzle of [fork, falseFork, ASSISTANT_PUZZLES.exposed])
    await s.apply(
      ingestChessPuzzleCsv,
      puzzle.csv.replace('hangingPiece', 'fork')
    );
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(openPuzzleLink, actor, puzzleLinkTo(falseFork.id));
  await s.until((world) => readPuzzleOnBoard(world, actor), {
    maxMs: 20_000,
    pred: (id) => id === falseFork.id,
  });
  await s.apply(openNamedChessPuzzle, actor, fork.id);
  expect(await s.read(readPuzzleOnBoard, actor)).toBe('companionFork');
  await s.apply(openNamedChessPuzzle, actor, falseFork.id);
  expect(await s.read(readPuzzleOnBoard, actor)).toBe(falseFork.id);
}, 120_000);
