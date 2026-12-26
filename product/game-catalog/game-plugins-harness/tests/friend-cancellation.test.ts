import { expect, test } from 'bun:test';
import {
  goBackInGame,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { openConformanceHarness } from './conformance-world';

test('cancel an unstarted friends table directly to game choices', async () => {
  await using s = await openConformanceHarness();
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', 'connect-four');
  await s.apply(openGameChoice, 'alice', 'vs-human');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('game-session-create').tap();
  await ui.get('game-session-cancel').tap();
  await ui.get('game-session-cancel-confirm').tap();
  await ui.get(Handles.gameChoices).expect.visible();
  expect(await ui.get('game-session-cancel-done').isVisible()).toBe(false);
  expect(await ui.get('game-session-board').isVisible()).toBe(false);
  await s.apply(openGameChoice, 'alice', 'vs-human');
  await ui.get('game-session-create').expect.visible();
  expect((await s.read(gameSessionView, 'alice')).current).toBeNull();
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);
