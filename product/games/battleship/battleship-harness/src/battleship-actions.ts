import { present } from '@platform/assert-shared/present';
import { LOCK_ON_MS } from '@product/battleship-client/battleship-board';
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
import type { GameSessionSeat } from '@product/game-session-harness/game-session-lineup';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import {
  GAME_SESSION_BOARD,
  playOnGameSessionBoard,
} from '@product/game-session-harness/game-session-moves';
import { closeGameSessionSheets } from '@product/game-session-harness/game-session-places';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { chooseGameSession } from '@product/game-session-harness/game-session-ui';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { BATTLESHIP_SETUP_BOARD } from './battleship-view';

type DriverNode = ReturnType<Awaited<ReturnType<typeof actorUi>>['get']>;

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

async function press(
  node: DriverNode,
  keyboard: boolean | undefined,
  key: 'enter' | 'space' = 'enter'
) {
  if (keyboard) await node.key(key);
  else await node.tap();
}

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

export const shootBattleship = scenarioAction<
  [actor: string, cell: string, keyboard?: boolean]
>({
  name: 'shootBattleship',
  act: async (s, actor: string, cell: string, keyboard?: boolean) => {
    const screen = await readGameSessionScreen(s, actor);
    if (screen?.current == null) throw new Error(`${actor} sees no game`);
    const ui = await actorUi(s, actor);
    const target = ui.get(`${GAME_SESSION_BOARD}-target-${cell}`);
    const queueing =
      (await ui.get(`${GAME_SESSION_BOARD}-queue-hint`).isVisible()) ||
      (await ui.get(`${GAME_SESSION_BOARD}-queued`).isVisible());
    const canAim =
      !queueing &&
      (await ui.get(`${GAME_SESSION_BOARD}-confirmation`).isVisible()) &&
      (await target.attribute('aria-disabled')) === 'false';
    if (canAim) {
      await playOnGameSessionBoard(s, actor, async () => {
        const boardUi = await actorUi(s, actor);
        await press(
          boardUi.get(`${GAME_SESSION_BOARD}-target-${cell}`),
          keyboard
        );
        const lock = boardUi.get(`${GAME_SESSION_BOARD}-lock-on`);
        await lock.wait('visible');
        await s.session.advanceTime(LOCK_ON_MS);
        await lock.wait('hidden');
        return 'made';
      });
      return;
    }
    await chooseGameSession(s, actor, {
      operation: 'move',
      uci: cell,
      ply: screen.current.moves.length,
    });
  },
});

export const chooseBattleshipTarget = scenarioAction({
  name: 'chooseBattleshipTarget',
  act: async (s, actor: string, cell: string) => {
    const ui = await actorUi(s, actor);
    await ui.get(`${GAME_SESSION_BOARD}-target-${cell}`).key('enter');
    await s.session.waitForIdle();
  },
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

export const listenToBattleship = scenarioAction({
  name: 'listenToBattleship',
  act: async (s, actor: string) => {
    await actorPage(s, actor);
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
