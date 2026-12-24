import { GAME_AUTOMATIONS } from '@product/game-catalog-shared/game-automations';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import {
  actorUi,
  ensureActor,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import { SyntheticUserApplication } from '@product/synthetic-population-behavior-shared/synthetic-user-application';
import { Handles } from '@product/test-ids-shared/handles';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { syntheticGameAdapter } from './synthetic-game-actions';
import { syntheticUserActor } from './synthetic-sign-in-actions';
import { givenSyntheticUser } from './synthetic-user-fixtures';

type SyntheticGame = (typeof GAME_AUTOMATIONS)[number];

function launcherGames(): readonly SyntheticGame[] {
  const families = Map.groupBy(
    GAME_AUTOMATIONS,
    (game) => game.rules.family ?? game.rules.id
  );
  return [...families].map(
    ([family, modes]) =>
      modes.find((mode) => mode.rules.id === family) ??
      present(modes[0], 'modes[0]')
  );
}
function drawFor(selected: SyntheticGame, label: string): number {
  const offered = launcherGames();
  assert.positiveInteger(
    offered.length,
    'synthetic launcher must offer at least one game'
  );
  const index = offered.indexOf(selected);
  if (index < 0)
    throw new Error(`${label} is a mode chosen inside its game, not offered`);
  return (index + 0.5) / offered.length;
}
export const givenSyntheticGameChoice = scenarioAction({
  name: 'givenSyntheticGameChoice',
  act: async (s, name: string) => {
    const actor = syntheticUserActor(name);
    await Promise.resolve(givenSyntheticUser.act(s, name, false));
    await Promise.resolve(backToTabs.act(s, actor));
    await (await actorUi(s, actor)).get(Handles.tabSpaces).tap();
    await ensureActor(s, 'bob');
  },
});
export const startSyntheticActivity = scenarioAction<
  [game: string, name?: string]
>({
  name: 'startSyntheticActivity',
  act: async (s, game: string, name = 'Cedar') => {
    const selected = syntheticGameAdapter(game);
    const draw = drawFor(selected, game);
    const actor = syntheticUserActor(name);
    const ui = await actorUi(s, actor);
    const application = new SyntheticUserApplication(ui, {
      games: GAME_AUTOMATIONS,
      clock: s.harness.clock,
      random: () => draw,
      username: actor,
      persona: {
        thinkingTime: { minMs: 2_000, maxMs: 8_000 },
        skillLevel: 'intermediate',
        rematchWeight: 0,
        hostingWeight: 1,
        favoriteGames: [],
      },
      emit: () => undefined,
    });
    application.authenticated();
    try {
      for (let tick = 0; tick < 6; tick += 1) {
        if (await ui.get('multiplayer-waiting').isVisible()) return;
        await application.tick({
          paused: false,
          draining: false,
          elapsedMs: tick * 1000,
          sessionMs: 60_000,
        });
        await s.session.advanceTime(1000);
        await s.session.waitForIdle();
        await s.session.advanceTime(1000);
      }
    } finally {
      application.close();
    }
  },
});
export async function syntheticGameChoice(s: ProductHarness, name = 'Cedar') {
  const ui = await actorUi(s, syntheticUserActor(name));
  const seekingOpponent = await ui.get('multiplayer-waiting').isVisible();
  const text = seekingOpponent
    ? await ui.get('multiplayer-waiting').text()
    : null;
  return {
    chosenGame:
      HARNESS_GAMES.find((game) =>
        text?.toLowerCase().includes(game.label.toLowerCase())
      )?.label ?? '',
    seekingOpponent,
  };
}
