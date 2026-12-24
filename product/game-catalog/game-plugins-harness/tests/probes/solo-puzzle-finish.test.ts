import { expect, test } from 'bun:test';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import {
  finishGamePuzzleAsAppCloses,
  solveGamePuzzlesDaily,
} from '@product/game-session-harness/puzzle-finishes';
import { solveKnownPuzzle } from '@product/game-session-harness/puzzle-moves';
import {
  countDevicePuzzles,
  stockMorePuzzles,
  writeKnownPuzzlePool,
} from '@product/game-session-harness/puzzle-pool';
import {
  readPuzzleOnBoard,
  readPuzzleProbe,
} from '@product/game-session-harness/puzzle-probe';
import { reopenPuzzleApp } from '@product/game-session-harness/puzzle-result-recovery';
import {
  moveOnToNextPuzzle,
  openGamePuzzles,
} from '@product/game-session-harness/puzzle-screen';
import {
  openPuzzleStatsPlace,
  readGameLogTitle,
  showGamePuzzleStats,
} from '@product/game-session-harness/puzzle-stats-records';
import {
  partition,
  refreshActorConnection,
  refreshActorQueries,
} from '@product/test-world-harness/actions';
import {
  returnToTabs,
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { MarkQuiet } from '@product/spaces-shared/space-quiet';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import { SOLO_COUNT_GAME } from './solo-count-game';

const SYSTEM = gameSystem('solo-finish', [SOLO_COUNT_GAME], {
  knownPuzzles: true,
});

async function readQueuedCommands(s: ProductHarness) {
  const link = await readSpaceLink(s, 'alice');
  if (link === null) throw new Error('Alice has no space');
  const env = await s.harness.client('alice');
  const keys = keyValueRoomClientKeywords(link.slice('/space/'.length));
  return new KeyValueClientRoomStorage(
    env.kv,
    keys.committed,
    keys.queue
  ).loadQueued();
}

// regression: solo-offline-catalogue-progression
test('thirty solo catalogue puzzles can be completed over three offline days', async () => {
  await using s = await openGameHarness(SYSTEM);
  const id = SOLO_COUNT_GAME.shared.id;
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(signInWithGoogleAsAccount, 'alice_phone', 'alice');
  await s.apply(returnToTabs, 'alice_phone');
  await s.apply(startSpace, 'alice');
  await s.apply(openGamePuzzles, 'alice', id);
  await s.apply(stockMorePuzzles, id, 30);
  await s.until((surf) => countDevicePuzzles(surf, 'alice', 'solo-count/'), {
    maxMs: 20_000,
    pred: (held) => held > 30,
  });
  await s.apply(partition, 'alice');
  await s.apply(refreshActorConnection, 'alice');
  await s.apply(refreshActorQueries, 'alice');
  try {
    await s.apply(solveGamePuzzlesDaily, 'alice', id, { perDay: 10, days: 3 });
  } catch (cause) {
    const queue = await s.read(readQueuedCommands);
    const pending = {
      count: queue.length,
      lastCommands: queue.slice(-3).map((entry) => entry.payload),
    };
    throw new Error(
      JSON.stringify({
        pending,
        puzzle: await s.read(readPuzzleOnBoard, 'alice'),
        probe: await s.read(readPuzzleProbe, 'alice'),
      }),
      { cause }
    );
  }
  expect((await s.read(readPuzzleProbe, 'alice'))?.status).toBe('solved');
}, 120_000);

// regression: solver-only-finish-on-close-stride
test('a clean finish sent before closing includes both solo actions', async () => {
  await using s = await openGameHarness(SYSTEM);
  const id = SOLO_COUNT_GAME.shared.id;
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(writeKnownPuzzlePool, id, [{ id: 'solo-count/two-twos' }]);
  await s.apply(startSpace, 'alice');
  await s.apply(openGamePuzzles, 'alice', id);
  await s.apply(finishGamePuzzleAsAppCloses, 'alice', id, 'clean');
  await s.apply(reopenPuzzleApp, 'alice', true);
  await s.apply(showGamePuzzleStats, 'alice', id);
  await s.apply(openPuzzleStatsPlace, 'alice', 'log');
  expect(
    await s.read(readGameLogTitle, 'alice', 'solo-count/two-twos')
  ).toStartWith('Solved');
}, 120_000);

// regression: solo-offline-catalogue-progression
test('two solo catalogue lines with the same supplied position solve without a connection', async () => {
  await using s = await openGameHarness(SYSTEM);
  const id = SOLO_COUNT_GAME.shared.id;
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(stockMorePuzzles, id, 2);
  await s.apply(writeKnownPuzzlePool, id, [
    { id: 'solo-count/more-0' },
    { id: 'solo-count/more-1' },
  ]);
  await s.apply(startSpace, 'alice');
  await s.apply(openGamePuzzles, 'alice', id);
  await s.apply(partition, 'alice');
  await s.apply(solveKnownPuzzle, 'alice', id);
  expect((await s.read(readPuzzleProbe, 'alice'))?.status).toBe('solved');
  await s.apply(moveOnToNextPuzzle, 'alice');
  await s.apply(solveKnownPuzzle, 'alice', id);
  expect((await s.read(readPuzzleProbe, 'alice'))?.status).toBe('solved');
  const queued = await s.read(readQueuedCommands);
  expect(
    queued
      .map((command) => command.payload)
      .filter(MarkQuiet.is)
      .filter((command) => !command.payload.quiet)
  ).toEqual([]);
}, 120_000);
