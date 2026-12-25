import { expect, test } from 'bun:test';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { writeKnownPuzzlePool } from '@product/game-session-harness/puzzle-pool';
import { openGamePuzzles } from '@product/game-session-harness/puzzle-screen';
import {
  isPuzzleStatsShown,
  readStatsPuzzleRating,
  showGamePuzzleStats,
} from '@product/game-session-harness/puzzle-stats-records';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import {
  partition,
  refreshActorConnection,
  refreshActorQueries,
} from '@product/test-world-harness/actions';
import {
  returnToTabs,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { SOLO_COUNT_GAME } from './solo-count-game';

const SYSTEM = gameSystem('watcher-own-stats', [SOLO_COUNT_GAME], {
  knownPuzzles: true,
});

// regression: puzzle-stats-unreachable-from-a-guest-space
test("a watcher in an offline host's space reaches their own puzzle stats", async () => {
  await using s = await openGameHarness(SYSTEM);
  const id = SOLO_COUNT_GAME.shared.id;
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(writeKnownPuzzlePool, id, [{ id: 'solo-count/two-twos' }]);
  await s.apply(startSpace, 'alice');
  await s.apply(openGamePuzzles, 'alice', id);
  const link = await s.read(readSpaceLink, 'alice');
  if (link === null) throw new Error('alice is not in a space');
  await s.apply(focusActor, 'bob');
  await s.apply(joinViaLink, 'bob', link);
  await s.apply(partition, 'alice');
  await s.apply(refreshActorConnection, 'alice');
  await s.apply(refreshActorQueries, 'alice');
  await s.apply(focusActor, 'bob');
  await s.apply(showGamePuzzleStats, 'bob', id);
  expect(await s.read(isPuzzleStatsShown, 'bob')).toBe(true);
  expect(await s.read(readStatsPuzzleRating, 'bob')).not.toBeNull();
}, 120_000);
