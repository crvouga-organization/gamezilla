import { GAME_AUTOMATIONS } from '@product/game-catalog-shared/game-automations';
import { givenMultiplayerPosition } from '@product/game-matchmaking-harness/matched-game-fixtures';
import {
  awaitGameMatch,
  givenOpponentSearch,
} from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { defaultMatchChoice } from '@product/game-matchmaking-shared/match-choice';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import { partition, restoreActorConnection } from '@product/test-world-harness/actions';
import { actorUi, pollUntil, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import { runScopedUsername } from '@product/test-world-harness/run-scope';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import { grantOperatorPermissions } from '@product/observatory-actions-harness/operator-access-actions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { showSpacesTab } from '@product/spaces-harness/space-ui';
import { configureUsername } from '@product/synthetic-population-behavior-shared/application-actions';
import { SyntheticUserApplication } from '@product/synthetic-population-behavior-shared/synthetic-user-application';
import { Handles } from '@product/test-ids-shared/handles';
import { present } from '@platform/assert-shared/present';
import { openSyntheticUserDirectory } from './observatory-actions';
import {
  givenSyntheticGameSpace,
  openSyntheticGame,
  syntheticGame,
  syntheticGameView,
} from './synthetic-game-actions';
import { syntheticUserActor } from './synthetic-sign-in-actions';
import { givenSyntheticUser } from './synthetic-user-fixtures';

const ALICE_CONTROL = 'alice';
const ALICE_LIST = 'alice:tablet';
const OPPONENT: Record<string, string> = { Cedar: 'bob', Maple: 'carol' };
const SYNTHETIC_USERS = ['Cedar', 'Maple'] as const;
const READY_MS = 15_000;

export const givenControlPanels = scenarioAction({
  name: 'givenControlPanels',
  act: async (s) => {
    for (const name of SYNTHETIC_USERS)
      await Promise.resolve(givenSyntheticUser.act(s, name, false));
    await Promise.resolve(signInWithGoogle.act(s, ALICE_CONTROL));
    await Promise.resolve(
      grantOperatorPermissions.act(s, ALICE_CONTROL, [
        PERMISSION.syntheticPopulationView,
        PERMISSION.syntheticPopulationInspect,
        PERMISSION.syntheticPopulationControl,
      ])
    );
    await Promise.resolve(
      signInWithGoogleAsAccount.act(s, ALICE_LIST, ALICE_CONTROL)
    );
    await Promise.resolve(openSyntheticUserDirectory.act(s, ALICE_LIST));
  },
});

export const openControlPanels = scenarioAction({
  name: 'openControlPanels',
  act: async (s) => {
    await Promise.resolve(openSyntheticUserDirectory.act(s, ALICE_LIST));
    await s.session.waitForIdle();
  },
});

async function shortPosition(
  s: ProductHarness,
  actor: string,
  label: string,
  gameId: string
): Promise<void> {
  const game = syntheticGame(label);
  if (!isTurnHarnessGame(game)) return;
  const victory = game.fixtures.firstSideVictory;
  const fen = game.shared.turnGame.rules.replay(victory, victory.length - 1);
  await Promise.resolve(
    givenMultiplayerPosition.act(s, actor, { gameId, fen })
  );
}

async function enterGameSpace(
  s: ProductHarness,
  player: string,
  label: string
): Promise<void> {
  await Promise.resolve(backToTabs.act(s, player));
  await showSpacesTab(s, player);
  const hosting = await (await actorUi(s, player))
    .get(Handles.spaceCard(player))
    .isVisible();
  await Promise.resolve(
    hosting
      ? openSyntheticGame.act(s, player, label)
      : givenSyntheticGameSpace.act(s, player, label)
  );
}

export const startSyntheticGame = scenarioAction({
  name: 'startSyntheticGame',
  act: async (s, name: string, label: string) => {
    const actor = syntheticUserActor(name);
    const person = present(OPPONENT[name], 'OPPONENT[name]');
    const matched = syntheticGame(label).shared.capabilities.matchmaking;
    if (matched === undefined)
      throw new Error(`${label} offers no matchmaking`);
    await Promise.resolve(signInWithGoogle.act(s, person));
    await Promise.resolve(backToTabs.act(s, person));
    await configureUsername(
      await actorUi(s, person),
      runScopedUsername(s, person)
    );
    for (const player of [actor, person]) {
      await enterGameSpace(s, player, label);
      await Promise.resolve(
        givenOpponentSearch.act(s, player, defaultMatchChoice(matched))
      );
    }
    await Promise.resolve(awaitGameMatch.act(s, actor, person, true));
    await Promise.resolve(openSyntheticGame.act(s, actor, label));
    const gameId = await pollUntil(
      s,
      async () => (await syntheticGameView(s, actor)).gameId,
      { maxMs: READY_MS, description: `${name} sees its matched game` }
    );
    await shortPosition(s, actor, label, gameId);
    await Promise.resolve(openSyntheticGame.act(s, actor, label));
  },
});

export const finishSyntheticGame = scenarioAction({
  name: 'finishSyntheticGame',
  act: async (s, name: string) => {
    const actor = syntheticUserActor(name);
    await bringToFront(s, actor);
    const application = new SyntheticUserApplication(await actorUi(s, actor), {
      games: GAME_AUTOMATIONS,
      clock: s.harness.clock,
      random: s.session.ports.random,
      username: actor,
      emit: () => undefined,
    });
    application.authenticated();
    try {
      await pollUntil(
        s,
        async () => {
          await application.continueCurrentGame();
          const game = await syntheticGameView(s, actor);
          return game.outcome !== null && game.outcome !== 'ongoing'
            ? true
            : null;
        },
        { maxMs: 180_000, description: `${name} plays to a result` }
      );
    } finally {
      application.close();
    }
  },
});

export const setAliceConnection = scenarioAction({
  name: 'setAliceConnection',
  act: async (s, online: boolean) => {
    for (const device of [ALICE_CONTROL, ALICE_LIST])
      await Promise.resolve(
        online
          ? restoreActorConnection.act(s, device)
          : partition.act(s, device)
      );
    await s.session.waitForIdle();
  },
});
