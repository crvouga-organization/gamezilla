import { expect, test } from 'bun:test';
import {
  offeredGameChoices,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { startSpace } from '@product/spaces-harness/space-actions';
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
  expect(await s.read(readGameSessionScreen, 'alice')).not.toBeNull();
}, 30_000);
