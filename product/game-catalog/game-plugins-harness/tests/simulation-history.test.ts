import { expect, test } from 'bun:test';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { attemptGameSession } from '@product/game-session-harness/game-session-ui';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { openConformanceHarness } from './conformance-world';

const openHistory = scenarioAction({
  name: 'openHistoryFromGameChoices',
  act: async (s) => {
    const ui = await actorUi(s, 'alice');
    await ui.get(Handles.gameChoice('history')).tap();
  },
});

test('Pong cancelled-game history navigation leaves the live board once', async () => {
  // regression: pong-history-navigation
  await using s = await openConformanceHarness();
  await s.apply(establishGameSession, 'pong', {
    second: 'open',
    active: false,
  });
  await s.apply(attemptGameSession, 'alice', { operation: 'cancel' });
  await s.apply(openHistory);
  await s.advanceTime(1000);
  const actual = await s.read(async (world) => ({
    rooms: world.harness.roomNode.listTopics().map((topic) => {
      const state = world.harness.roomNode.inspect(topic)?.committedState ?? {};
      return {
        topic,
        selected: GamesRoomAttr.selected.from(state),
        screen: GamesRoomAttr.screen.from(state),
      };
    }),
    history: await (await actorUi(world, 'alice'))
      .get('game-history-statistics')
      .isVisible(),
  }));
  expect(actual).toMatchObject({ history: true });
});
