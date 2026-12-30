import { present } from '@platform/assert-shared/present';
import { LOCK_ON_MS } from '@product/battleship-client/battleship-board';
import {
  GAME_SESSION_BOARD,
  playOnGameSessionBoard,
} from '@product/game-session-harness/game-session-moves';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { chooseGameSession } from '@product/game-session-harness/game-session-ui';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';

export type DriverNode = ReturnType<Awaited<ReturnType<typeof actorUi>>['get']>;

async function press(
  node: DriverNode,
  keyboard: boolean | undefined,
  key: 'enter' | 'space' = 'enter'
) {
  if (keyboard) await node.key(key);
  else await node.tap();
}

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
