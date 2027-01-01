import { seekGameOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import { startSpace } from '@product/spaces-harness/space-actions';
import { letTimePass } from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';

const WAITING_MS = 15_000;
const MINUTE_MS = 60_000;

export const requestLiveUpdate = scenarioAction({
  name: 'requestLiveUpdate',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await ui.get('live-watch-request').tap();
  },
});

export const stayAloneAsGuest = scenarioAction({
  name: 'stayAloneAsGuest',
  act: async (s, actor: string, minutes: number) => {
    await Promise.resolve(startSpace.act(s, actor));
    await Promise.resolve(letTimePass.act(s, minutes * MINUTE_MS));
  },
});

export const lookForOpponent = scenarioAction({
  name: 'lookForOpponent',
  act: async (s, actor: string, game: string) => {
    await Promise.resolve(
      seekGameOpponent.act(s, actor, game.toLowerCase().replaceAll(' ', '-'))
    );
    await (await actorUi(s, actor))
      .get('multiplayer-waiting')
      .expect.visible({ timeoutMs: WAITING_MS });
  },
});
