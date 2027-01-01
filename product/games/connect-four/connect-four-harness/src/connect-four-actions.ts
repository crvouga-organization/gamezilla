import { present } from '@platform/assert-shared/present';
import {
  establishGameSession,
  type GameSessionSeat,
} from '@product/game-session-harness/game-session-lineup';
import {
  GAME_SESSION_BOARD,
  playOnGameSessionBoard,
} from '@product/game-session-harness/game-session-moves';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { chooseGameSession } from '@product/game-session-harness/game-session-ui';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';

const COLUMNS = 7;
const column = (index: number) => `${GAME_SESSION_BOARD}-column-${index + 1}`;

export type ConnectFourSetup = {
  readonly host?: string;
  readonly red?: GameSessionSeat;
  readonly yellow?: GameSessionSeat;
  readonly ready?: boolean;
  readonly active?: boolean;
  readonly moves?: readonly number[];
  readonly watchers?: readonly string[];
};

export const establishConnectFour = scenarioAction({
  name: 'establishConnectFour',
  act: async (s, options: ConnectFourSetup = {}) => {
    await Promise.resolve(
      establishGameSession.act(s, 'connect-four', {
        ...(options.host === undefined ? {} : { host: options.host }),
        ...(options.red === undefined ? {} : { first: options.red }),
        ...(options.yellow === undefined ? {} : { second: options.yellow }),
        ...(options.ready === undefined ? {} : { ready: options.ready }),
        ...(options.active === undefined ? {} : { active: options.active }),
        ...(options.watchers === undefined
          ? {}
          : { watchers: options.watchers }),
        moves: (options.moves ?? []).map(String),
      })
    );
  },
});

export const dropConnectFour = scenarioAction({
  name: 'dropConnectFour',
  act: async (s, actor: string, index: number, keyboard = false) => {
    const ui = await actorUi(s, actor);
    const game = (await readGameSessionScreen(s, actor))?.current;
    if (game === null || game === undefined)
      throw new Error('No Connect Four game');
    const target = ui.get(column(index));
    if (
      Number.isInteger(index) &&
      index >= 0 &&
      index < COLUMNS &&
      (await target.attribute('aria-disabled')) === 'false'
    ) {
      await playOnGameSessionBoard(s, actor, async () => {
        if (keyboard) await target.key('enter');
        else await target.tap();
        return 'made';
      });
      return;
    }
    await chooseGameSession(s, actor, {
      operation: 'move',
      uci: String(index),
      ply: game.moves.length,
    });
  },
});

export const clickConnectFourColumn = scenarioAction({
  name: 'clickConnectFourColumn',
  act: async (s, actor: string, index: number) => {
    const ui = await actorUi(s, actor);
    await playOnGameSessionBoard(s, actor, async () => {
      await ui.get(column(index)).tap();
      return 'made';
    });
  },
});

export const previewConnectFour = scenarioAction({
  name: 'previewConnectFour',
  act: async (s, actor: string, index: number) => {
    const ui = await actorUi(s, actor);
    await ui.get(column(index)).key('arrowRight');
    await ui.key('arrowLeft');
  },
});

export const preferConnectFourReducedMotion = scenarioAction({
  name: 'preferConnectFourReducedMotion',
  act: async (s, actor: string) => {
    await present(
      s.actors.get(actor),
      's.actors.get(actor)'
    ).device.setReducedMotion(true);
  },
});

export async function connectFourColumn(
  s: ProductHarness,
  actor: string,
  index: number
) {
  const node = (await actorUi(s, actor)).get(column(index));
  return {
    full: await node.attribute('data-full'),
    disabled: await node.attribute('aria-disabled'),
    label: await node.attribute('aria-label'),
    shortcuts: await node.attribute('aria-keyshortcuts'),
  };
}

export const CONNECT_FOUR_ACTIONS = [
  establishConnectFour,
  dropConnectFour,
  clickConnectFourColumn,
  previewConnectFour,
  preferConnectFourReducedMotion,
];
