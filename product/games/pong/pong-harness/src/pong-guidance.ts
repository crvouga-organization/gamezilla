import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { PongPaddle, readPongCourt } from './pong-view';

export type GuidanceCourt = Pick<
  Awaited<ReturnType<typeof readPongCourt>>,
  'ball' | 'faces' | 'height' | 'radius'
>;

function landing(
  court: GuidanceCourt,
  previous: GuidanceCourt['ball'],
  side: PongPaddle
) {
  const dx = court.ball.x - previous.x;
  const distance = court.faces[side] - court.ball.x;
  if (dx === 0 || distance / dx < 0) return court.ball.y;
  const y = court.ball.y + ((court.ball.y - previous.y) * distance) / dx;
  const span = court.height - 2 * court.radius;
  const period = 2 * span;
  if (period <= 0) return court.ball.y;
  const folded = (((y - court.radius) % period) + period) % period;
  return court.radius + Math.min(folded, period - folded);
}

export function pongGuidance(
  court: GuidanceCourt,
  previous: GuidanceCourt['ball'],
  winner: PongPaddle
): Readonly<Record<PongPaddle, number>> {
  const target = (side: PongPaddle) => {
    assert.positive(court.height, 'pong court height must be positive');
    const y = landing(court, previous, side);
    return side === winner
      ? Math.round((y / court.height) * 1000)
      : y < court.height / 2
        ? 1000
        : 0;
  };
  return { left: target('left'), right: target('right') };
}
