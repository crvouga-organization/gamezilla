import { expect } from 'bun:test';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { startSpace } from '@product/spaces-harness/space-actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

const chooseOpponent = scenarioAction({
  name: 'choosePracticeOpponent',
  act: async (s, actor: string, option: string) => {
    const ui = await actorUi(s, actor);
    await ui.get(option).tap();
    await ui.get('study-play-white').tap();
  },
});

Given('{actor} is choosing a Chess Study opponent', async (w, actor: Actor) => {
  await w.s.apply(startSpace, actor);
  await w.s.apply(pickGame, actor, 'chess');
  await w.s.apply(openGameChoice, actor, 'study');
  const ui = await w.s.read(actorUi, actor);
  await ui.get('chess-study-board').wait('visible');
  const play = ui.get('study-computer');
  if (!(await play.isVisible())) await ui.get('game-command-more').tap();
  await play.tap();
});

When('{actor} chooses the Summit level and plays White', (w, actor: Actor) =>
  w.s.apply(chooseOpponent, actor, 'level-summit')
);

When(
  '{actor} chooses the attacking player Kit and plays White',
  (w, actor: Actor) => w.s.apply(chooseOpponent, actor, 'opponent-kit')
);

Then(
  '{actor} sees Summit and its estimated practice rating beside the board',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    expect(await ui.get('study-opponent').text()).toMatch(
      /Ellis · Summit · ~\d+/
    );
  }
);

Then(
  '{actor} sees Kit at the default level beside the board',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    await ui
      .get('study-opponent')
      .expect.text('Kit · Steady', { exact: false });
  }
);

Then("Kit answers {actor}'s e4 with c5", async (w, actor: Actor) => {
  const ui = await w.s.read(actorUi, actor);
  await ui.get('chess-study-board-square-e2').key('enter');
  await ui.get('chess-study-board-square-e4').key('enter');
  await w.s.advanceTime(500);
  expect(
    await ui.get('chess-study-board-square-c5').attribute('aria-label')
  ).toContain('Black pawn');
});
