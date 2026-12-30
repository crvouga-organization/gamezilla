import { validation } from '@platform/assert-shared/singleton';
import type { Driver } from '@platform/ui-testing-shared/driver';
import {
  type GuidanceCourt,
  pongGuidance,
} from '@product/pong-harness/pong-guidance';
import { readPongCourt } from '@product/pong-harness/pong-view';
import { JOURNEY_WAIT_MS } from './journey-gestures';

const BOARD = 'multiplayer-board';
export type PongJourneySide = 'white' | 'black';
export type PongJourneyStart = {
  readonly gameId: string;
  readonly side: PongJourneySide;
  readonly targetScore: number;
  readonly score: Readonly<Record<'left' | 'right', number>>;
  readonly court: GuidanceCourt;
};

export const pongJourneyCourt = (ui: Driver) => readPongCourt(ui, BOARD);

export async function pongJourneyStart(
  ui: Driver,
  expectedSide?: PongJourneySide
): Promise<PongJourneyStart> {
  const status = ui.get(`${BOARD}-status`);
  if (expectedSide !== undefined) {
    const paddle = expectedSide === 'white' ? 'Left' : 'Right';
    await ui
      .get('multiplayer-colour')
      .wait(
        { text: `play ${paddle}`, exact: false },
        { timeoutMs: JOURNEY_WAIT_MS }
      );
  }
  await status.wait(
    { text: ['Serve in', 'Keep the ball in play.'], exact: false },
    { timeoutMs: JOURNEY_WAIT_MS }
  );
  const [gameId, side, court] = await Promise.all([
    ui.get('multiplayer-game').attribute('data-game-id'),
    ui.get('multiplayer-seat-near').attribute('data-side'),
    pongJourneyCourt(ui),
  ]);
  validation.ok(
    gameId !== null && gameId !== '',
    'No matched Pong game is shown'
  );
  validation.ok(
    side === 'white' || side === 'black',
    'No assigned Pong paddle is shown'
  );
  return {
    gameId,
    score: court.score,
    side,
    targetScore: court.targetScore,
    court: {
      ball: court.ball,
      faces: court.faces,
      height: court.height,
      radius: court.radius,
    },
  };
}

async function steerWithArrows(
  ui: Driver,
  side: PongJourneySide,
  targetY: number
): Promise<void> {
  const paddle = ui.get(
    `${BOARD}-${side === 'white' ? 'first' : 'second'}-paddle`
  );
  const [top, size] = await Promise.all([
    paddle.attribute('y'),
    paddle.attribute('height'),
  ]);
  const height = Number(size);
  validation.ok(top !== null && height > 0, 'No Pong paddle is shown');
  const distance = targetY - (Number(top) + height / 2);
  const court = ui.get(BOARD);
  if (Math.abs(distance) <= height / 4) {
    await court.key('arrowUp', 'keyup');
    await court.key('arrowDown', 'keyup');
  } else {
    await court.key(distance < 0 ? 'arrowDown' : 'arrowUp', 'keyup');
    await court.key(distance < 0 ? 'arrowUp' : 'arrowDown', 'keydown');
  }
}

export function createPongJourneyGuide(
  court: GuidanceCourt,
  side: PongJourneySide,
  winner: PongJourneySide
) {
  let previous = court.ball;
  const paddle = side === 'white' ? 'left' : 'right';
  const winningPaddle = winner === 'white' ? 'left' : 'right';
  return async (ui: Driver): Promise<boolean> => {
    const status = ui.get(`${BOARD}-status`);
    const finished = async () =>
      (await status.attribute('data-stage')) === 'finished';
    await status.expect.visible();
    if (await finished()) return true;
    const marker = ui.get(`${BOARD}-ball`);
    const [x, y] = await Promise.all([
      marker.attribute('data-ball-x'),
      marker.attribute('data-ball-y'),
    ]);
    const ball = { x: Number(x), y: Number(y) };
    validation.ok(
      x !== null &&
        y !== null &&
        Number.isFinite(ball.x) &&
        Number.isFinite(ball.y),
      'No Pong ball is shown'
    );
    const target = pongGuidance({ ...court, ball }, previous, winningPaddle)[
      paddle
    ];
    previous = ball;
    try {
      const slider = ui.get(`${BOARD}-${side}-control`);
      if (await slider.isVisible()) {
        await slider.input(String(target));
      } else {
        await steerWithArrows(ui, side, (target / 1000) * court.height);
      }
    } catch (error) {
      if (await finished()) return true;
      throw error;
    }
    return false;
  };
}
