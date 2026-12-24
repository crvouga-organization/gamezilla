import { expect, test } from 'bun:test';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { playNextKnownMove } from '@product/game-session-harness/puzzle-moves';
import { writeKnownPuzzlePool } from '@product/game-session-harness/puzzle-pool';
import { readPuzzleProbe } from '@product/game-session-harness/puzzle-probe';
import { openGamePuzzles } from '@product/game-session-harness/puzzle-screen';
import {
  puzzleContinuationSounds,
  readPuzzleSoundsPlayed,
} from '@product/game-session-harness/puzzle-sounds';
import { startSpace } from '@product/spaces-harness/space-actions';
import {
  returnToTabs,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import { configureSounds } from '@product/test-world-harness/sounds-preference';
import { COUNTING_RACE_GAME } from '../reference-game/counting-race-game';
import { SOLO_COUNT_GAME } from './solo-count-game';

const SYSTEM = gameSystem('solo-feedback', [SOLO_COUNT_GAME], {
  knownPuzzles: true,
});

// regression: solver-only-hearing-requires-reply
test('a solo continuation has one movement sound and an opponent continuation has two', () => {
  expect(puzzleContinuationSounds(SOLO_COUNT_GAME)).toEqual([
    'correct move',
    'move',
  ]);
  expect(puzzleContinuationSounds(COUNTING_RACE_GAME)).toEqual([
    'correct move',
    'move',
    'move',
  ]);
});

// regression: solver-only-first-correct-feedback
test('the first solo action from zero advances once and plays its correct-move cue', async () => {
  await using s = await openGameHarness(SYSTEM);
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(configureSounds, 'alice', true);
  await s.apply(writeKnownPuzzlePool, SOLO_COUNT_GAME.shared.id, [
    { id: 'solo-count/two-twos' },
  ]);
  await s.apply(startSpace, 'alice');
  await s.apply(openGamePuzzles, 'alice', SOLO_COUNT_GAME.shared.id);
  expect((await s.read(readPuzzleProbe, 'alice'))?.solveIdx).toBe(0);
  const before = (
    await s.read(readPuzzleSoundsPlayed, 'alice', SOLO_COUNT_GAME.shared.id)
  ).length;
  await s.apply(playNextKnownMove, 'alice', SOLO_COUNT_GAME.shared.id);
  await s.advanceTime(1_000);
  expect((await s.read(readPuzzleProbe, 'alice'))?.solveIdx).toBe(1);
  const sounds = await s.read(
    readPuzzleSoundsPlayed,
    'alice',
    SOLO_COUNT_GAME.shared.id
  );
  expect([...sounds.slice(before)].sort()).toEqual(['correct move', 'move']);
}, 120_000);
