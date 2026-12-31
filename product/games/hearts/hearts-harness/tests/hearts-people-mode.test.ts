import { expect, test } from 'bun:test';
import {
  offeredGameChoices,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { startSpace } from '@product/spaces-harness/space-actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-hearts-harness';

// regression: hearts-harness-retired-session-choice
test('Hearts is played with people through the vs-human choice', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', 'hearts');
  const offered: readonly string[] = await s.read(offeredGameChoices, 'alice');
  expect(offered).toContain('vs-human');
  expect(offered).not.toContain('game-session');
  await s.apply(openGameChoice, 'alice', 'vs-human');
  const screen = await s.until(
    (world) => readGameSessionScreen(world, 'alice'),
    { maxMs: 5000, pred: (shown) => shown !== null }
  );
  expect(screen).not.toBeNull();
}, 30_000);
