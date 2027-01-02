import { expect } from 'bun:test';
import {
  answerGameBack,
  goBackInGame,
  openSpaceMode,
} from '@product/game-session-harness/game-navigation';
import {
  gameSessionTimeLeftMs,
  readGameSessionScreen,
} from '@product/game-session-harness/game-session-screen';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

Given('{actor} is choosing how to play chess', async (w, actor: Actor) => {
  await w.s.apply(startSpace, actor);
  await w.s.apply(openSpaceMode, actor, 'vs-bot', 'chess');
});
When(
  '{actor} starts a bot game with the 5+3 preset',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    if (await ui.get(Handles.spaceModes).isVisible())
      await w.s.apply(openSpaceMode, actor, 'vs-bot', 'chess');
    await ui.get('bot-preset-5+3').tap();
    await w.s.until((s) => readGameSessionScreen(s, actor), {
      pred: (probe) => probe?.current?.status === 'active',
    });
  }
);
Then(
  '{actor} plays a bot with five minutes and three seconds added per move',
  async (w, actor: Actor) => {
    const probe = await w.s.read(readGameSessionScreen, actor);
    expect(probe?.current).toMatchObject({
      black: { kind: 'bot' },
      status: 'active',
    });
    const left = await w.s.read(gameSessionTimeLeftMs, actor);
    expect(left).toBeGreaterThan(299_000);
    expect(left).toBeLessThanOrEqual(300_000);
  }
);
When('{actor} leaves that practice board', async (w, actor: Actor) => {
  await w.s.apply(goBackInGame, actor);
  await w.s.apply(answerGameBack, actor, 'confirm');
});
Then(
  '{actor} sees 5+3 marked as her last chess preset',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    await ui.get('bot-preset-5+3').expect.text('Last played', { exact: false });
  }
);
When('{actor} opens custom bot setup', async (w, actor: Actor) => {
  const ui = await w.s.read(actorUi, actor);
  if (!(await ui.get('play-bots-settings').isVisible()))
    await w.s.apply(openSpaceMode, actor, 'vs-bot', 'chess');
});
Then(
  '{actor} can change the settings before starting the chess game',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    await ui.get('play-bots-settings').expect.visible();
    await ui.get('game-session-start').expect.visible();
    expect((await w.s.read(readGameSessionScreen, actor))?.current).toBeNull();
  }
);
