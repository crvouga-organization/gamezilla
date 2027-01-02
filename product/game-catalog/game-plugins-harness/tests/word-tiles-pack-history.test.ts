import { test } from 'bun:test';
import {
  goBackInGame,
  openSpaceMode,
} from '@product/game-session-harness/game-navigation';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';

test('Word Tiles opens puzzle history and match history independently', async () => {
  await using s = await openConformanceHarness();
  const actor = 'alice';
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  await s.apply(openSpaceMode, actor, 'history', 'word-tiles');
  const ui = await s.read(actorUi, actor);
  await ui.get('game-history-empty').expect.visible();
  await ui.get(Handles.gameChoice('puzzle-history')).tap();
  await ui.get('content-library-history').expect.visible();
  await s.apply(goBackInGame, actor);
  await ui.get('game-history-empty').expect.visible();
});
