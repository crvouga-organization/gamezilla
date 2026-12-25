import { expect, test } from 'bun:test';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { solveKnownPuzzle } from '@product/game-session-harness/puzzle-moves';
import { writeKnownPuzzlePool } from '@product/game-session-harness/puzzle-pool';
import {
  openPuzzleReviewFromLog,
  readPuzzleReview,
} from '@product/game-session-harness/puzzle-review-records';
import { openGamePuzzles } from '@product/game-session-harness/puzzle-screen';
import {
  openPuzzleStatsPlace,
  readGameLogTitle,
  showGamePuzzleStats,
} from '@product/game-session-harness/puzzle-stats-records';
import { startSpace } from '@product/spaces-harness/space-actions';
import {
  returnToTabs,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import { SOLO_COUNT_GAME } from './solo-count-game';

const SYSTEM = gameSystem('solo-personal-stats', [SOLO_COUNT_GAME], {
  knownPuzzles: true,
});

// regression: puzzle-stats-require-game-wrapper
// regression: solo-personal-review-opens-at-zero
test('personal stats and review are inherited without a game-owned settings wrapper', async () => {
  expect(SOLO_COUNT_GAME.slice).toBeUndefined();
  await using s = await openGameHarness(SYSTEM);
  const id = SOLO_COUNT_GAME.shared.id;
  const puzzle = 'solo-count/two-twos';
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(writeKnownPuzzlePool, id, [{ id: puzzle }]);
  await s.apply(startSpace, 'alice');
  await s.apply(openGamePuzzles, 'alice', id);
  await s.apply(solveKnownPuzzle, 'alice', id);
  await s.apply(showGamePuzzleStats, 'alice', id);
  await s.apply(openPuzzleStatsPlace, 'alice', 'log');
  expect(await s.read(readGameLogTitle, 'alice', puzzle)).toStartWith('Solved');
  await s.apply(openPuzzleReviewFromLog, 'alice', puzzle);
  expect((await s.read(readPuzzleReview, 'alice'))?.move).toBe(2);
}, 120_000);
