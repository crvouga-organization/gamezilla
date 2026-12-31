import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import {
  PONG_MATCH_BOARD,
  pongBoardId,
  pongControlledPaddles,
} from './pong-controls-view';
import type { PongPaddle } from './pong-view';

export type PongPlace = 'middle' | 'upper edge' | 'lower edge';

async function pongPaddlePlace(
  s: ProductHarness,
  actor: string,
  paddle: PongPaddle,
  board: string
): Promise<string> {
  const ui = await actorUi(s, actor);
  const drawing = ui.get(`${board}-drawing`);
  const rect = ui.get(
    `${board}-${paddle === 'left' ? 'first' : 'second'}-paddle`
  );
  const courtHeight = Number(
    (await drawing.attribute('viewBox'))?.split(' ')[3]
  );
  const top = Number(await rect.attribute('y'));
  const height = Number(await rect.attribute('height'));
  if (top === 0) return 'upper edge';
  if (top + height === courtHeight) return 'lower edge';
  return top + height / 2 === courtHeight / 2 ? 'middle' : 'moving';
}

export async function pongSharedView(s: ProductHarness, actor = 'alice') {
  await bringToFront(s, actor);
  const ui = await actorUi(s, actor);
  const board = await pongBoardId(s, actor);
  const gameShown = await ui.get(board).isVisible();
  const paddlePlace = new Map<string, string>();
  const owners = new Map<string, string>();
  if (gameShown) {
    for (const paddle of ['left', 'right'] as const)
      paddlePlace.set(paddle, await pongPaddlePlace(s, actor, paddle, board));
    for (const position of board === PONG_MATCH_BOARD ? ['near', 'far'] : []) {
      const seat = ui.get(`multiplayer-seat-${position}`);
      const side = await seat.attribute('data-side');
      owners.set(
        side === 'white' ? 'left' : 'right',
        (await seat.text()) ?? ''
      );
    }
  }
  return {
    gameShown,
    paddlePlace,
    owners,
    controlledPaddles: await pongControlledPaddles(s, actor, board),
  };
}

export async function pongAbsenceView(s: ProductHarness, actor: string) {
  await bringToFront(s, actor);
  const ui = await actorUi(s, actor);
  const line = ui.get('game-absence-countdown');
  return {
    countdown: (await line.isVisible()) ? await line.text() : null,
    outcome: await ui.get('multiplayer-game').attribute('data-outcome'),
  };
}
