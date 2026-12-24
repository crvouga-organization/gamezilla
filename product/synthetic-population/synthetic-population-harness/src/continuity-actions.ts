import { GAME_AUTOMATIONS } from '@product/game-catalog-shared/game-automations';
import { restartApp } from '@product/test-world-harness/actions';
import { actorUi, pollUntil, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import { readProfileUsernameShown } from '@product/profile-harness/profile-ui-reads';
import { gameForPosition } from '@product/synthetic-population-behavior-shared/game-automation';
import { Handles } from '@product/test-ids-shared/handles';
import { present } from '@platform/assert-shared/present';
import { openSyntheticGame, syntheticGameView } from './synthetic-game-actions';
import { completeSyntheticGame } from './synthetic-population-control-actions';
import { givenSyntheticUser } from './synthetic-user-fixtures';
import { syntheticPersonaOf } from './synthetic-user-reads';

export async function syntheticContinuity(s: ProductHarness) {
  await bringToFront(s, 'cedar');
  return {
    account: await signedInAccountOf(s, 'cedar'),
    board: await syntheticGameView(s, 'cedar'),
    persona: await syntheticPersonaOf(s, 'Cedar').catch(() => null),
  };
}
export async function syntheticUsername(s: ProductHarness) {
  await bringToFront(s, 'cedar');
  return readProfileUsernameShown(s, 'cedar');
}
export async function syntheticAvailable(s: ProductHarness) {
  await bringToFront(s, 'cedar');
  const ui = await actorUi(s, 'cedar');
  return (
    (await signedInAccountOf(s, 'cedar')) !== null &&
    (await ui.get(Handles.tabSpaces).isVisible())
  );
}
async function settledGameScreen(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  for (let turn = 0; turn < 100; turn++) {
    if (!(await ui.get('multiplayer-loading').isVisible())) return;
    await s.session.advanceTime(0);
    await s.session.waitForIdle();
  }
  throw new Error(`${actor}'s game screen never finished loading`);
}
export async function syntheticGameShown(
  s: ProductHarness,
  position: string | null = null
) {
  const played =
    position === null
      ? undefined
      : gameForPosition(GAME_AUTOMATIONS, position).rules.id;
  await Promise.resolve(openSyntheticGame.act(s, 'cedar', played));
  await settledGameScreen(s, 'cedar');
  return syntheticContinuity(s);
}
export const reopenSyntheticApp = scenarioAction({
  name: 'reopenSyntheticApp',
  act: async (s, gameId: string | null) => {
    const path = await present(
      s.actors.get('cedar'),
      "s.actors.get('cedar')"
    ).currentPath();
    await Promise.resolve(restartApp.act(s, 'cedar'));
    if (gameId !== null) {
      await present(s.actors.get('cedar'), "s.actors.get('cedar')").openLink(
        path
      );
      await Promise.resolve(openSyntheticGame.act(s, 'cedar'));
    }
  },
});
export const givenFinishedSyntheticGame = scenarioAction({
  name: 'givenFinishedSyntheticGame',
  act: async (s, name: string, game?: string) => {
    await Promise.resolve(givenSyntheticUser.act(s, name, true, game));
    await Promise.resolve(completeSyntheticGame.act(s));
    await pollUntil(
      s,
      async () => {
        const board = await syntheticGameView(s, 'cedar');
        return board.gameId !== null &&
          board.outcome !== null &&
          ['white', 'black', 'draw'].includes(board.outcome)
          ? board
          : null;
      },
      { maxMs: 15_000, description: 'Cedar sees the completed game result' }
    );
  },
});
export const givenSyntheticContinuity = scenarioAction({
  name: 'givenSyntheticContinuity',
  act: async (s, activity: string, game?: string) => {
    if (activity === 'Finished')
      await Promise.resolve(givenFinishedSyntheticGame.act(s, 'Cedar', game));
    else
      await Promise.resolve(
        givenSyntheticUser.act(s, 'Cedar', activity === 'Playing', game)
      );
  },
});
