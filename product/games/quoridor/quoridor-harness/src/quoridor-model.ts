import { present } from '@platform/assert-shared/present';
import {
  GAME_SESSION_BOARD,
  playOnGameSessionBoard,
} from '@product/game-session-harness/game-session-moves';
import { chooseGameSession } from '@product/game-session-harness/game-session-ui';
import type { QuoridorMode } from '@product/quoridor-shared/quoridor-config';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { establishQuoridor, quoridorView } from './quoridor-actions';

const QUORIDOR_ACTORS = ['alice', 'bob', 'carol', 'dave'] as const;

const establishQuoridorModel = scenarioAction({
  name: 'establishQuoridorModel',
  act: (s, mode: QuoridorMode, beginning: string) =>
    establishQuoridor.act(s, {
      mode,
      ...(beginning === 'start' ? {} : { fixture: `${mode}-model-near` }),
    }),
});

const placeQuoridorModelWall = scenarioAction({
  name: 'placeQuoridorModelWall',
  act: async (
    s,
    placement: {
      readonly player: number;
      readonly column: number;
      readonly row: number;
      readonly direction: number;
    }
  ) => {
    const { player, column, row, direction } = placement;
    const actor = present(QUORIDOR_ACTORS[player], 'QUORIDOR_ACTORS[player]');
    const view = await quoridorView(s, actor);
    await chooseGameSession(s, actor, {
      operation: 'move',
      uci: `${String.fromCharCode(97 + column)}${row + 1}${direction === 0 ? 'h' : 'v'}`,
      ply: present(view.current, 'view.current').moves.length,
    });
  },
});

export const passQuoridorTurn = scenarioAction({
  name: 'passQuoridorTurn',
  act: async (s, actor: string) => {
    const view = await quoridorView(s, actor);
    const ui = await actorUi(s, actor);
    const pass = ui.get(`${GAME_SESSION_BOARD}-action-pass`);
    if (view.mySide === view.current?.turn && (await pass.isVisible())) {
      await playOnGameSessionBoard(s, actor, async () => {
        await pass.key('enter');
        return 'made';
      });
    } else
      await chooseGameSession(s, actor, {
        operation: 'move',
        uci: 'pass',
        ply: present(view.current, 'view.current').moves.length,
      });
  },
});

export const QUORIDOR_MODEL_ACTIONS = [
  establishQuoridorModel,
  placeQuoridorModelWall,
  passQuoridorTurn,
];
