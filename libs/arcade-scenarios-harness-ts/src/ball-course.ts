import type { PongSide } from '@libs/pong-shared-ts/pong-state';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Broken } from './arcade-match';
import type { PongMoment } from './pong-court';
import { broken, COURT, NEAR, SIDES } from './pong-court';

const SECONDS = 1 / COURT.ticks;

function folded(y: number): number {
  const top = COURT.ball;
  const span = COURT.height - 2 * COURT.ball;
  const period = 2 * span;
  assert.positive(period, 'a court is higher than its ball');
  const turns = (y - top) / period;
  const offset = (turns - Math.floor(turns)) * period;
  return top + (offset <= span ? offset : period - offset);
}

type Reach = { readonly side: PongSide; readonly gap: number };

function pauseOf({ stats }: PongMoment['before']): number {
  return stats?.freeze ?? 0;
}

function restedAfterASmash({ before, after }: PongMoment): Broken | null {
  const { ball } = after;
  const { x, y, vx, vy } = before.ball;
  const still =
    ball.x === x && ball.y === y && ball.vx === vx && ball.vy === vy;
  const quiet =
    after.feedback.paddles === before.feedback.paddles &&
    after.feedback.points === before.feedback.points;
  return still && quiet && pauseOf(after) === pauseOf(before) - 1
    ? null
    : broken('a ball did not rest after a smash', {
        before: { ...before.ball, pause: pauseOf(before) },
        after: { ...ball, pause: pauseOf(after) },
      });
}

function reached({ before, after }: PongMoment): Reach | null {
  const { x, y, vx, vy } = before.ball;
  for (const side of SIDES) {
    const face = COURT.face[side];
    const seconds = (face - x) / vx;
    const toward = side === 'left' ? vx < 0 : vx > 0;
    if (!toward || seconds < 0 || seconds > SECONDS) continue;
    const from = before.paddles[side].y;
    const paddle = from + ((after.paddles[side].y - from) * seconds) / SECONDS;
    return { side, gap: Math.abs(folded(y + vy * seconds) - paddle) };
  }
  return null;
}

function flewFreely({ before, after }: PongMoment): Broken | null {
  const { x, y, vx, vy } = before.ball;
  const { ball } = after;
  const wrong =
    Math.abs(ball.x - (x + vx * SECONDS)) > NEAR ||
    Math.abs(ball.y - folded(y + vy * SECONDS)) > NEAR ||
    Math.abs(ball.vx - vx) > NEAR ||
    Math.abs(Math.abs(ball.vy) - Math.abs(vy)) > NEAR ||
    pauseOf(after) !== 0;
  return wrong
    ? broken('a ball that met no paddle did not fly on in a straight line', {
        before: before.ball,
        after: ball,
      })
    : null;
}

function cameBack(moment: PongMoment, reach: Reach | null): Broken | null {
  const { before, after } = moment;
  const { ball } = after;
  const evidence = { before: before.ball, after: ball, reach };
  if (reach === null || reach.gap > COURT.halfPaddle + COURT.ball + NEAR)
    return broken('a paddle returned a ball it did not reach', evidence);
  const speed = Math.hypot(before.ball.vx, before.ball.vy);
  const faster = Math.min(COURT.fastest, speed + COURT.hit);
  if (Math.abs(Math.hypot(ball.vx, ball.vy) - faster) > NEAR)
    return broken('a returned ball does not have the speed of a return', {
      ...evidence,
      faster,
    });
  const pause = faster >= COURT.smash ? COURT.smashPause : 0;
  if (pauseOf(after) !== pause)
    return broken('a returned ball does not rest exactly after a smash', {
      ...evidence,
      faster,
      pause: pauseOf(after),
    });
  const away = reach.side === 'left' ? ball.vx > 0 : ball.vx < 0;
  if (!away || Math.abs(ball.vy) > COURT.steepest * Math.abs(ball.vx) + NEAR)
    return broken('a returned ball does not fly back into the court', evidence);
  return null;
}

export function theBallKeepsItsCourse(moment: PongMoment): Broken | null {
  const { before, after } = moment;
  if (before.phase !== 'playing' || before.variant !== undefined) return null;
  if (pauseOf(before) > 0) return restedAfterASmash(moment);
  const hits = after.feedback.paddles - before.feedback.paddles;
  const reach = reached(moment);
  if (hits === 1) return cameBack(moment, reach);
  if (hits !== 0)
    return broken('one paddle hit was not counted once', { hits });
  if (reach !== null && reach.gap < COURT.halfPaddle + COURT.ball - NEAR)
    return broken('a ball went through a paddle', {
      before: before.ball,
      after: after.ball,
      reach,
    });
  return after.feedback.points === before.feedback.points
    ? flewFreely(moment)
    : null;
}

function scorerAfter({ ball }: PongMoment['before']): PongSide | undefined {
  const x = ball.x + ball.vx * SECONDS;
  if (x <= -COURT.ball) return 'right';
  return x >= COURT.width + COURT.ball ? 'left' : undefined;
}

export function pointsFollowAMissedBall(moment: PongMoment): Broken | null {
  const { before, after } = moment;
  const gains = SIDES.map((side) => after.score[side] - before.score[side]);
  const evidence = { before: before.score, after: after.score };
  if (gains.some((gain) => gain < 0 || gain > 3))
    return broken('a score changed by an impossible amount', evidence);
  const winners = SIDES.filter((_, index) => gains[index] !== 0);
  if (winners.length > 1)
    return broken('both players scored at the same time', evidence);
  if (winners.length === 1 && before.phase !== 'playing')
    return broken('a point was given while no ball was in play', {
      ...evidence,
      phase: before.phase,
    });
  if (before.phase !== 'playing' || before.variant !== undefined) return null;
  const scorer = scorerAfter(before);
  return winners[0] === scorer &&
    gains.every((gain) => gain === 0 || gain === 1)
    ? null
    : broken('the point does not go to the player whose ball was missed', {
        ...evidence,
        ball: before.ball,
        scorer,
      });
}
