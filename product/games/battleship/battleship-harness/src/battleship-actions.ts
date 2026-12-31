import { present } from '@platform/assert-shared/present';
import { battleshipAutomation } from '@product/battleship-shared/battleship-automation';
import type { ShipId } from '@product/battleship-shared/battleship-board';
import {
  chooseSetupShip,
  placeShipOnSetupBoard,
  setupBoardIsEditable,
  turnSetupShip,
} from '@product/battleship-shared/battleship-setup-gestures';
import {
  chooseOfflineArrangedGameSessionSetup,
  operateGameSessionControls,
} from '@product/game-session-harness/game-session-controls';
import {
  establishGameSession,
  type GameSessionSeat,
} from '@product/game-session-harness/game-session-lineup';
import { playOnGameSessionBoard } from '@product/game-session-harness/game-session-moves';
import { closeGameSessionSheets } from '@product/game-session-harness/game-session-places';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  chooseBattleshipTarget,
  type DriverNode,
  listenToBattleship,
  shootBattleship,
} from './battle-actions';
import { BATTLESHIP_SETUP_BOARD } from './battleship-view';

export type BattleshipLineup = {
  readonly host?: string;
  readonly first?: GameSessionSeat;
  readonly second?: GameSessionSeat;
  readonly watchers?: readonly string[];
  readonly ready?: boolean;
  readonly active?: boolean;
  readonly chooseSetups?: boolean;
  readonly fleets?: { readonly first?: string; readonly second?: string };
  readonly shots?: readonly string[];
};

function battleshipFleets(fleets: BattleshipLineup['fleets']): {
  white?: string;
  black?: string;
} {
  const setups: { white?: string; black?: string } = {};
  if (fleets?.first !== undefined) setups.white = fleets.first;
  if (fleets?.second !== undefined) setups.black = fleets.second;
  return setups;
}

function battleshipLineupArgs(lineup: BattleshipLineup) {
  const { fleets, shots, ...rest } = lineup;
  return {
    ...rest,
    setups: battleshipFleets(fleets),
    moves: shots ?? [],
  };
}

export const establishBattleship = scenarioAction({
  name: 'establishBattleship',
  act: async (s, lineup: BattleshipLineup = {}) => {
    await Promise.resolve(
      establishGameSession.act(s, 'battleship', battleshipLineupArgs(lineup))
    );
  },
});

async function openFleetSetup(s: ProductHarness, actor: string): Promise<void> {
  await closeGameSessionSheets(s, actor);
}

export const showFleetSetup = scenarioAction({
  name: 'showFleetSetup',
  act: openFleetSetup,
});

async function setupBoard(s: ProductHarness, actor: string) {
  await openFleetSetup(s, actor);
  const ui = await actorUi(s, actor);
  return (await setupBoardIsEditable(ui, BATTLESHIP_SETUP_BOARD)) ? ui : null;
}

async function chooseShip(
  s: ProductHarness,
  actor: string,
  ship: ShipId,
  keyboard: boolean | undefined
): Promise<void> {
  const ui = await actorUi(s, actor);
  await chooseSetupShip(ui, BATTLESHIP_SETUP_BOARD, ship, keyboard);
  await s.session.waitForIdle();
}

type ShipPlacement = Parameters<typeof placeShipOnSetupBoard>[2];

export const placeBattleshipShip = scenarioAction<
  [actor: string, placement: ShipPlacement, keyboard?: boolean]
>({
  name: 'placeBattleshipShip',
  act: async (
    s,
    actor: string,
    placement: ShipPlacement,
    keyboard?: boolean
  ) => {
    await openFleetSetup(s, actor);
    const ui = await actorUi(s, actor);
    await placeShipOnSetupBoard(
      ui,
      BATTLESHIP_SETUP_BOARD,
      placement,
      keyboard
    );
    await s.session.waitForIdle();
  },
});

export const rotateBattleshipShip = scenarioAction<
  [actor: string, ship: ShipId, keyboard?: boolean]
>({
  name: 'rotateBattleshipShip',
  act: async (s, actor: string, ship: ShipId, keyboard?: boolean) => {
    if ((await setupBoard(s, actor)) === null) return;
    await chooseShip(s, actor, ship, keyboard);
    await turnSetupShip(
      await actorUi(s, actor),
      BATTLESHIP_SETUP_BOARD,
      ship,
      keyboard
    );
    await s.session.waitForIdle();
  },
});

const arrangeBattleshipFleet = scenarioAction({
  name: 'arrangeBattleshipFleet',
  act: async (s, actor: string, fleet: string) => {
    const ui = await setupBoard(s, actor);
    if (ui === null) return;
    await battleshipAutomation.arrange?.(ui, BATTLESHIP_SETUP_BOARD, fleet);
    await s.session.waitForIdle();
  },
});

export const askForRandomFleet = scenarioAction({
  name: 'askForRandomFleet',
  act: async (s, actor: string) => {
    await openFleetSetup(s, actor);
    const ui = await actorUi(s, actor);
    await tapRandomFleetIfPressable(ui.get('game-session-setup-random'), () =>
      s.session.waitForIdle()
    );
  },
});

type PressableNode = Pick<DriverNode, 'isVisible' | 'attribute' | 'tap'>;

export async function tapRandomFleetIfPressable(
  random: PressableNode,
  waitForIdle: () => Promise<void>
): Promise<void> {
  if (!(await pressable(random))) return;
  await random.tap();
  await waitForIdle();
}

async function pressable(node: PressableNode): Promise<boolean> {
  return (
    (await node.isVisible()) &&
    (await node.attribute('disabled')) === null &&
    (await node.attribute('aria-disabled')) !== 'true'
  );
}

export const becomeBattleshipReady = scenarioAction({
  name: 'becomeBattleshipReady',
  act: async (s, actor: string) => {
    const screen = await readGameSessionScreen(s, actor);
    const side = screen?.mySide ?? null;
    const game = screen?.current ?? null;
    if (
      side === null ||
      game === null ||
      (game.setupReady ?? []).includes(side)
    )
      return;
    const choose = (await actorUi(s, actor)).get('game-session-setup-choose');
    if (await pressable(choose)) {
      await playOnGameSessionBoard(s, actor, async () => {
        await choose.tap();
        return 'made';
      });
      return;
    }
    await chooseOfflineArrangedGameSessionSetup(s, actor);
  },
});

export const startBattleship = scenarioAction({
  name: 'startBattleship',
  act: (s, actor: string) =>
    operateGameSessionControls(s, actor, { operation: 'start' }),
});

export const preferBattleshipReducedMotion = scenarioAction({
  name: 'preferBattleshipReducedMotion',
  act: async (s, actor: string) => {
    await present(
      s.actors.get(actor),
      's.actors.get(actor)'
    ).device.setReducedMotion(true);
  },
});

export const BATTLESHIP_ACTIONS = [
  establishBattleship,
  placeBattleshipShip,
  rotateBattleshipShip,
  arrangeBattleshipFleet,
  askForRandomFleet,
  becomeBattleshipReady,
  startBattleship,
  shootBattleship,
  chooseBattleshipTarget,
  preferBattleshipReducedMotion,
  listenToBattleship,
];
