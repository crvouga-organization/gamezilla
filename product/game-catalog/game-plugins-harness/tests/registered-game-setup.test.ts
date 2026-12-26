import { expect, test } from 'bun:test';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import {
  goBackInGame,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import {
  gameSystem,
  openGameHarness,
} from '@product/game-session-harness/game-system';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { setUpGameMode } from '@product/test-world-harness/game-tiles';
import { present } from './present-value';

const system = gameSystem('registered-game-setup', HARNESS_GAMES, {
  knownPuzzles: true,
  puzzleOnly: GAME_DEFINITIONS.flatMap((shared) =>
    shared.registration === undefined
      ? [
          {
            shared,
            client: present(
              GAME_CLIENT_DEFINITIONS.find((client) => client.id === shared.id),
              shared.id
            ),
          },
        ]
      : []
  ),
});

const selectMode = scenarioAction({
  name: 'selectRegisteredSetupMode',
  act: async (s, id: string) => setUpGameMode(s, await actorUi(s, 'alice'), id),
});

const setup = {
  'vs-bot': 'game-session-start',
  'vs-human': 'game-session-create',
  matchmaking: 'multiplayer-find',
  'puzzle-feed': Handles.puzzleFeedSetup,
  'puzzle-packs': 'content-play-packs',
  'puzzle-build': 'content-create-puzzle',
};

for (const client of GAME_CLIENT_DEFINITIONS) {
  for (const { kind, screen } of client.actions) {
    if (kind === 'learn') continue;
    test(`${client.id} · ${kind} opens setup and Back returns to the menu`, async () => {
      await using s = await openGameHarness(system);
      await s.apply(signInWithGoogle, 'alice');
      await s.apply(startSpace, 'alice');
      await s.apply(pickGame, 'alice', client.id);
      const ui = await s.read((world) => actorUi(world, 'alice'));
      await s.apply(openGameChoice, 'alice', screen);
      await ui.get(setup[kind]).expect.visible();
      const variants = GAME_CLIENT_DEFINITIONS.filter(
        (other) =>
          (other.family ?? other.id) === (client.family ?? client.id) &&
          other.actions.some((action) => action.kind === kind)
      );
      if (variants.length > 1) {
        await s.apply(selectMode, client.id);
        await ui.get(setup[kind]).expect.visible();
      } else {
        expect(await ui.get(Handles.gameModes).isVisible()).toBe(false);
      }
      await s.apply(goBackInGame, 'alice');
      await ui.get(Handles.gameChoices).expect.visible();
    }, 120_000);
  }
}

const families = new Set(
  GAME_CLIENT_DEFINITIONS.map((client) => client.family ?? client.id)
);

test.each([...families])(
  '%s ends its menu with Settings and returns there on Back',
  async (game) => {
    await using s = await openGameHarness(system);
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(startSpace, 'alice');
    await s.apply(pickGame, 'alice', game);
    const ui = await s.read(actorUi, 'alice');
    const menu = ui.get(Handles.gameChoices);
    const settings = ui.get(Handles.gameChoice('settings'));
    const label = present(await settings.text(), 'settings label');
    expect((await menu.text())?.trim().endsWith(label)).toBe(true);
    await s.apply(openGameChoice, 'alice', 'settings');
    await ui.get('game-settings').expect.visible();
    await s.apply(goBackInGame, 'alice');
    await menu.expect.visible();
    await settings.expect.visible();
  },
  120_000
);
