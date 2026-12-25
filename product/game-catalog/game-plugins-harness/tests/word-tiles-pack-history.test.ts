import { test } from 'bun:test';
import {
  goBackInGame,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { startSpace } from '@product/spaces-harness/space-actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';

test('Word Tiles opens puzzle history and match history independently', async () => {
  await using s = await openConformanceHarness();
  const actor = 'alice';
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(pickGame, actor, 'word-tiles');
  const ui = await s.read(actorUi, actor);
  await s.apply(openGameChoice, actor, 'puzzle-history');
  await ui.get('content-library-history').expect.visible();
  await s.apply(goBackInGame, actor);
  await s.apply(openGameChoice, actor, 'history');
  await ui.get('game-history-empty').expect.visible();
});
