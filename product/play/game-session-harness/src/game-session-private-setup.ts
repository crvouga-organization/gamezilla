import {
  gameSessionAwaitingSetup,
  gameSessionSetupReadySides,
} from '@product/game-session-shared/game-session-state';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import { controlIsEnabled } from '@platform/ui-testing-shared/control-is-enabled';
import { readGameSessionProbe } from './game-session-probe';
import {
  gameSessionReference,
  sendGameSessionChoice,
  waitGameSessionSettled,
} from './game-session-ui';
import type { TurnHarnessGame } from './harness-game';
import { turnHarnessGameAt } from './harness-game-of';
import { keepOwnPrivateSetup } from './own-private-setups';

const GAME_SESSION_SETUP_BOARD = 'game-session-setup';
const CHOOSE = 'game-session-setup-choose';

async function openGameSessionSetupBoard(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  return (await actorUi(s, actor)).get(GAME_SESSION_SETUP_BOARD).isVisible();
}

export function anotherCompleteSetup(
  game: TurnHarnessGame,
  others: readonly (string | null)[]
): string {
  const setup = game.shared.turnGame.rules.setup;
  if (setup === undefined) throw new Error(`${game.label} has no setups`);
  for (let draw = 0; draw < 64; draw += 1) {
    const drawn = setup.random(() => (draw + 0.5) / 64);
    if (!others.includes(drawn)) return drawn;
  }
  throw new Error(`${game.label} draws no other setup`);
}

async function screenOf(s: ProductHarness, actor: string) {
  const probe = await readGameSessionProbe(s, actor);
  if (probe?.current == null)
    throw new Error(`${actor} sees no game session to set up`);
  return { probe, game: turnHarnessGameAt(s, probe.current.fen) };
}

async function boardTakesSetup(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const { probe } = await screenOf(s, actor);
  const game = probe.current;
  return (
    game !== null &&
    probe.connected &&
    gameSessionAwaitingSetup(game) &&
    probe.mySide !== null &&
    !gameSessionSetupReadySides(game).includes(probe.mySide) &&
    (await openGameSessionSetupBoard(s, actor))
  );
}

export const arrangeGameSessionPrivateSetup = scenarioAction({
  name: 'arrangeGameSessionPrivateSetup',
  act: async (s, actor: string, setup: string | null) => {
    keepOwnPrivateSetup(s, actor);
    if (setup === null) return;
    const { game } = await screenOf(s, actor);
    const arrange = game.shared.automation.turns.arrange;
    if (arrange === undefined)
      throw new Error(`${game.label} has no setup board gesture`);
    await bringToFront(s, actor);
    await openGameSessionSetupBoard(s, actor);
    await arrange(await actorUi(s, actor), GAME_SESSION_SETUP_BOARD, setup);
  },
});

export const chooseGameSessionPrivateSetup = scenarioAction({
  name: 'chooseGameSessionPrivateSetup',
  act: async (s, actor: string) => {
    const { probe } = await screenOf(s, actor);
    const ui = await actorUi(s, actor);
    await bringToFront(s, actor);
    const control = ui.get(CHOOSE);
    const enabled =
      (await control.isVisible()) &&
      controlIsEnabled(
        await control.attribute('disabled'),
        await control.attribute('aria-disabled')
      );
    if (enabled) {
      await control.tap();
      await waitGameSessionSettled(s, actor, probe.settled);
      return;
    }
    const arranged = probe.privateSetup?.arranged;
    if (arranged) {
      await sendGameSessionChoice(s, actor, {
        operation: 'setup',
        setup: arranged,
        ...(await gameSessionReference(s, actor)),
      });
    }
  },
});

export const changeGameSessionPrivateSetup = scenarioAction({
  name: 'changeGameSessionPrivateSetup',
  act: async (s, actor: string, setup: string) => {
    keepOwnPrivateSetup(s, actor);
    if (await boardTakesSetup(s, actor)) {
      const { game } = await screenOf(s, actor);
      const arrange = game.shared.automation.turns.arrange;
      if (arrange === undefined)
        throw new Error(`${game.label} has no setup board gesture`);
      await bringToFront(s, actor);
      await arrange(await actorUi(s, actor), GAME_SESSION_SETUP_BOARD, setup);
      return;
    }
    await sendGameSessionChoice(s, actor, {
      operation: 'setup',
      setup,
      ...(await gameSessionReference(s, actor)),
    });
  },
});

type PrivateSetupShown = {
  readonly arranged: string | null;
  readonly own: string | null;
  readonly status: string | null;
};

export async function gameSessionPrivateSetupShown(
  s: ProductHarness,
  actor: string
): Promise<PrivateSetupShown> {
  const probe = await readGameSessionProbe(s, actor);
  const ui = await actorUi(s, actor);
  const board = await ui.get(GAME_SESSION_SETUP_BOARD).isVisible();
  const status = ui.get(`${GAME_SESSION_SETUP_BOARD}-status`);
  return {
    arranged: board ? (probe?.privateSetup?.arranged ?? null) : null,
    own: probe?.privateSetup?.own ?? null,
    status: (await status.isVisible()) ? ((await status.text()) ?? '') : null,
  };
}
