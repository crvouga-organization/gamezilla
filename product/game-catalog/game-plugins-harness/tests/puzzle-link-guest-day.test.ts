import { expect, test } from 'bun:test';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import {
  startUnnamedPuzzle,
  useUpPuzzleStartsToday,
} from '@product/game-session-harness/puzzle-allowance';
import {
  openPuzzleLink,
  puzzleLinkTo,
} from '@product/game-session-harness/puzzle-link';
import {
  knownPuzzlesOf,
  solveKnownPuzzle,
  theKnownPuzzle,
} from '@product/game-session-harness/puzzle-moves';
import { readPuzzleOnBoard } from '@product/game-session-harness/puzzle-probe';
import { hasPlayedPuzzle } from '@product/game-session-harness/puzzle-records';
import {
  moveOnToNextPuzzle,
  moveOnWithoutWaiting,
} from '@product/game-session-harness/puzzle-screen';
import {
  isPuzzleLimitShown,
  isPuzzleLimitUsageOffered,
  readPuzzleStartsLeft,
} from '@product/game-session-harness/puzzle-screen-observations';
import { startSpace } from '@product/spaces-harness/space-actions';
import { configureUsageLimits } from '@product/test-world-harness/usage-policy';
import { SOLO_COUNT_GAME } from './probes/solo-count-game';

const SYSTEM = gameSystem('puzzle-link-guest-day', [SOLO_COUNT_GAME], {
  knownPuzzles: true,
});
const GAME_ID = SOLO_COUNT_GAME.shared.id;
const KNOWN = theKnownPuzzle(SOLO_COUNT_GAME).record.id;

// regression: puzzle-guest-day-plays-linked-puzzle
test('a guest who has played 18 Solo count puzzles today opens the link to the known puzzle as a first attempt', async () => {
  await using s = await openGameHarness(SYSTEM);
  await s.apply(configureUsageLimits, 'bob', {
    ratedPuzzles: { guest: 20, free: null, paid: null },
  });
  await s.apply(startSpace, 'bob');
  await s.apply(startUnnamedPuzzle, 'bob', GAME_ID);
  expect(await s.read(readPuzzleOnBoard, 'bob')).not.toBe(KNOWN);
  await s.apply(useUpPuzzleStartsToday, 'bob', 18);
  await s.apply(solveKnownPuzzle, 'bob', GAME_ID);
  expect(await s.read(hasPlayedPuzzle, 'bob', KNOWN)).toBe(false);

  await s.apply(openPuzzleLink, 'bob', puzzleLinkTo(KNOWN));
  await s.until((surf) => readPuzzleOnBoard(surf, 'bob'), {
    maxMs: 20_000,
    pred: (id) => id === KNOWN,
  });
  const left = await s.until((surf) => readPuzzleStartsLeft(surf, 'bob'), {
    maxMs: 20_000,
    pred: (remaining) => remaining === 1,
  });
  expect(left).toBe(1);
}, 120_000);

test('Next offers usage details when the guest finishes the pool on the last allowed start', async () => {
  await using s = await openGameHarness(SYSTEM);
  await s.apply(configureUsageLimits, 'bob', {
    ratedPuzzles: { guest: 20, free: null, paid: null },
  });
  await s.apply(startSpace, 'bob');
  await s.apply(startUnnamedPuzzle, 'bob', GAME_ID);
  const pool = knownPuzzlesOf(SOLO_COUNT_GAME).map((p) => p.record.id);
  await s.apply(useUpPuzzleStartsToday, 'bob', 20 - pool.length + 1);
  const played = [];
  for (const index of pool.keys()) {
    if (index > 0) await s.apply(moveOnToNextPuzzle, 'bob');
    played.push(await s.read(readPuzzleOnBoard, 'bob'));
    await s.apply(solveKnownPuzzle, 'bob', GAME_ID);
  }
  expect(new Set(played)).toEqual(new Set(pool));
  expect(await s.read(isPuzzleLimitShown, 'bob')).toBe(false);

  await s.apply(moveOnWithoutWaiting, 'bob');
  await s.until((surf) => isPuzzleLimitShown(surf, 'bob'), { maxMs: 15_000 });
  expect(await s.read(isPuzzleLimitUsageOffered, 'bob')).toBe(true);
  expect(await s.read(readPuzzleOnBoard, 'bob')).toBeNull();
}, 120_000);
