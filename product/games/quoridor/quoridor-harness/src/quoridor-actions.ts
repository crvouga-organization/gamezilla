import { present } from '@platform/assert-shared/present';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import {
  GAME_SESSION_BOARD,
  gameSessionBoardTakes,
  playOnGameSessionBoard,
} from '@product/game-session-harness/game-session-moves';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { chooseGameSession } from '@product/game-session-harness/game-session-ui';
import { decodeQuoridor } from '@product/quoridor-shared/quoridor';
import type { QuoridorMode } from '@product/quoridor-shared/quoridor-config';
import { quoridorCellName } from '@product/quoridor-shared/quoridor-geometry';
import { QUORIDOR_IDS } from '@product/quoridor-shared/quoridor-rules';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { QUORIDOR_POSITIONS } from './quoridor-fixtures';

export type QuoridorSetup = {
  readonly mode?: QuoridorMode;
  readonly fixture?: string;
  readonly moves?: readonly string[];
  readonly active?: boolean;
  readonly watchers?: readonly string[];
  readonly first?: string;
  readonly second?: string;
  readonly third?: string;
  readonly fourth?: string;
};

function quoridorSeats(options: QuoridorSetup) {
  return {
    ...(options.first === undefined ? {} : { first: options.first }),
    ...(options.second === undefined ? {} : { second: options.second }),
    ...(options.third === undefined ? {} : { third: options.third }),
    ...(options.fourth === undefined ? {} : { fourth: options.fourth }),
  };
}

function quoridorMoves(options: QuoridorSetup): readonly string[] {
  return options.moves ?? QUORIDOR_POSITIONS[options.fixture ?? ''] ?? [];
}

export const establishQuoridor = scenarioAction({
  name: 'establishQuoridor',
  act: (s, options: QuoridorSetup = {}) =>
    establishGameSession.act(s, QUORIDOR_IDS[options.mode ?? 'classic'], {
      ...(options.active === undefined ? {} : { active: options.active }),
      ...(options.watchers === undefined ? {} : { watchers: options.watchers }),
      ...quoridorSeats(options),
      moves: quoridorMoves(options),
    }),
});

export const moveQuoridorPawn = scenarioAction({
  name: 'moveQuoridorPawn',
  act: async (s, actor: string, cell: string, keyboard = false) => {
    const ui = await actorUi(s, actor);
    const screen = await readGameSessionScreen(s, actor);
    if (screen?.current == null) throw new Error('No Quoridor game');
    const moveMode = ui.get(`${GAME_SESSION_BOARD}-mode-move`);
    if (screen.current.status === 'active' && (await moveMode.isVisible()))
      await moveMode.key('enter');
    const target = ui.get(`${GAME_SESSION_BOARD}-action-${cell}`);
    if (
      (await gameSessionBoardTakes(s, actor, cell)) &&
      (await target.attribute('aria-disabled')) === 'false'
    ) {
      await playOnGameSessionBoard(s, actor, async () => {
        if (keyboard) await target.key('enter');
        else await target.tap();
        return 'made';
      });
    } else
      await chooseGameSession(s, actor, {
        operation: 'move',
        uci: cell,
        ply: screen.current.moves.length,
      });
  },
});

export const placeQuoridorWall = scenarioAction({
  name: 'placeQuoridorWall',
  act: async (
    s,
    actor: string,
    placement: {
      readonly orientation: string;
      readonly cell: string;
      readonly keyboard?: boolean;
      readonly previewOnly?: boolean;
    }
  ) => {
    const { orientation, cell, keyboard } = placement;
    const ui = await actorUi(s, actor);
    const suffix = orientation === 'horizontal' ? 'h' : 'v';
    const action = `${cell}${suffix}`;
    const screen = await readGameSessionScreen(s, actor);
    if (screen?.current == null) throw new Error('No Quoridor game');
    const coordinates = ui.get(`${GAME_SESSION_BOARD}-coordinates`);
    if (await coordinates.isVisible()) await coordinates.key('enter');
    const wallMode = ui.get(`${GAME_SESSION_BOARD}-mode-${suffix}`);
    if (
      screen.current.status !== 'active' ||
      !(await wallMode.isVisible()) ||
      (await wallMode.attribute('disabled')) !== null
    ) {
      if (placement.previewOnly) throw new Error('Wall preview unavailable');
      await chooseGameSession(s, actor, {
        operation: 'move',
        uci: action,
        ply: screen.current.moves.length,
      });
      return;
    }
    await wallMode.key('enter');
    const target = ui.get(`${GAME_SESSION_BOARD}-action-${action}`);
    const select = () => (keyboard ? target.key('enter') : target.tap());
    if (placement.previewOnly) {
      await select();
      await s.session.waitForIdle();
    } else if (await gameSessionBoardTakes(s, actor, action)) {
      await playOnGameSessionBoard(s, actor, async () => {
        await select();
        const confirm = ui.get(`${GAME_SESSION_BOARD}-wall-commit`);
        if (keyboard) await confirm.key('enter');
        else await confirm.tap();
        return 'made';
      });
    } else {
      await target.key('arrowRight');
      await target.key('arrowLeft');
      await select();
      await s.session.waitForIdle();
    }
  },
});

export const preferQuoridorReducedMotion = scenarioAction({
  name: 'preferQuoridorReducedMotion',
  act: (s, actor: string) =>
    present(s.actors.get(actor), 's.actors.get(actor)').device.setReducedMotion(
      true
    ),
});

export async function quoridorView(s: ProductHarness, actor = 'alice') {
  const screen = await readGameSessionScreen(s, actor);
  if (screen?.current == null) throw new Error('No Quoridor board');
  const game = decodeQuoridor(screen.position);
  const ui = await actorUi(s, actor);
  const suffix = await quoridorToolSuffix((id) => ui.get(id).isVisible());
  const pawnLabels: string[] = [];
  for (const cell of game.pawns) {
    pawnLabels.push(
      (await ui
        .get(
          `${GAME_SESSION_BOARD}-action-${quoridorCellName(cell, game.size)}${suffix}`
        )
        .attribute('aria-label')) ?? ''
    );
  }
  return {
    ...screen,
    game,
    pawnLabels,
    boardLabel: await ui.get(GAME_SESSION_BOARD).attribute('aria-label'),
    wallStatus: await ui.get(`${GAME_SESSION_BOARD}-wall-status`).text(),
  };
}

export async function quoridorWallEdges(s: ProductHarness, cell: string) {
  const ui = await actorUi(s, 'alice');
  const suffix = await quoridorToolSuffix((id) => ui.get(id).isVisible());
  const target = ui.get(`${GAME_SESSION_BOARD}-action-${cell}${suffix}`);
  return {
    top: await target.attribute('data-edge-top'),
    right: await target.attribute('data-edge-right'),
  };
}

export async function quoridorToolSuffix(
  isVisible: (testId: string) => Promise<boolean>
): Promise<string> {
  if (await isVisible(`${GAME_SESSION_BOARD}-action-a1h`)) return 'h';
  return (await isVisible(`${GAME_SESSION_BOARD}-action-a1v`)) ? 'v' : '';
}

export const QUORIDOR_ACTIONS = [
  establishQuoridor,
  moveQuoridorPawn,
  placeQuoridorWall,
  preferQuoridorReducedMotion,
];
