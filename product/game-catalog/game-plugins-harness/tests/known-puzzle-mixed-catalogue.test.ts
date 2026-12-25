import { expect, test } from 'bun:test';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { CHESS_HARNESS_GAME } from '@product/chess-root-harness/chess-harness-game';
import {
  admitCataloguePuzzle,
  insertNewCatalogueRows,
} from '@product/game-puzzle-shared/puzzle-catalogue';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { readCataloguePuzzle } from '@product/game-session-harness/puzzle-pool';
import {
  readPuzzleOnBoard,
  readPuzzleProbe,
} from '@product/game-session-harness/puzzle-probe';
import { readCataloguePuzzles } from '@product/game-session-harness/puzzle-records';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { enterKnownPuzzle, enterKnownPuzzleRated } from './steps/puzzle-world';

const extra = admitCataloguePuzzle(
  createTurnGames([CHESS_HARNESS_GAME.shared.turnGame]),
  {
    record: {
      id: '04ZkB',
      position: '5Q2/3q3k/p1rP1pp1/1p2b2p/1B6/P6P/6P1/3R3K b - - 4 34',
      line: ['a6a5', 'f8e7', 'd7e7', 'd6e7'],
      rating: 1196,
      ratingDeviation: 75,
      popularity: 100,
      plays: 878,
      themes: ['advancedPawn', 'advantage', 'endgame', 'short'],
    },
    source: { url: null, tags: [] },
  }
);
const system = gameSystem('chess-rating-catalogue', [CHESS_HARNESS_GAME], {
  knownPuzzles: true,
  beside: [
    {
      name: 'game:preloaded-puzzle',
      seedServer: async (db) => {
        if (!extra.ok) throw new Error(extra.detail);
        await insertNewCatalogueRows(db, [extra.row], '2026-01-01T00:00:00Z');
      },
    },
  ],
});

// regression: known-puzzle-mixed-catalogue
test('a catalogue containing 04ZkB opens 01Xbe by name and distinct puzzles at 1300 and 1700', async () => {
  await using s = await openGameHarness(system);
  const world: HarnessWorld = {
    s,
    memo: new Map(),
    ctx: {
      featureUri: 'product/play/specs/puzzle-rating.feature',
      featureName: 'Puzzle rating',
      scenarioName: 'Rated puzzles in a shared catalogue',
      scenarioLine: 58,
      packageName: '@product/game-plugins-harness',
      tags: [],
      testId: 'known-puzzle-mixed-catalogue',
      variant: { id: 'chess', label: 'chess' },
    },
  };
  const before = await s.read(readCataloguePuzzles, '');
  expect(before).toContain('04ZkB');
  await enterKnownPuzzle(world, 'alice');
  expect(await s.read(readPuzzleOnBoard, 'alice')).toBe('01Xbe');
  await enterKnownPuzzleRated(world, 'bob', 1300);
  expect((await s.read(readPuzzleProbe, 'bob'))?.puzzleRating).toBe(1300);
  const easier = await s.read(readPuzzleOnBoard, 'bob');
  if (easier === null) throw new Error('Bob has no puzzle');
  await enterKnownPuzzleRated(world, 'alice', 1700);
  expect((await s.read(readPuzzleProbe, 'alice'))?.puzzleRating).toBe(1700);
  expect(await s.read(readPuzzleOnBoard, 'alice')).not.toBe(easier);
  expect((await s.read(readCataloguePuzzle, easier))?.rating).toBe(1300);
  const after = await s.read(readCataloguePuzzles, '');
  for (const id of before) expect(after).toContain(id);
}, 120_000);
