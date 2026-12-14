import { PONG_CONFIG } from '@libs/pong-shared-ts/pong-config';
import { pongPositionCodec } from '@libs/pong-shared-ts/pong-game';
import {
  otherPongSide,
  type PongSide,
  type PongState,
} from '@libs/pong-shared-ts/pong-state';
import { pointValue, winsPointTarget } from '@libs/pong-shared-ts/pong-variant';
import { t } from '@lingui/core/macro';
import type { GameCoachTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';

function matchPoint(state: PongState, own: PongSide): GameCoachTip | null {
  const points = state.phase === 'playing' ? pointValue(state) : 1;
  const wins = (side: PongSide) =>
    winsPointTarget(state, side, state.score[side] + points);
  const canWin = wins(own);
  const canLose = wins(otherPongSide(own));
  if (!canWin && !canLose) return null;
  return {
    topic: 'paddleMatch',
    urgent: true,
    mood: canWin ? 'delighted' : 'concerned',
    message:
      canWin && canLose
        ? t`This rally decides it. Aim for clean contact.`
        : canWin
          ? t`Win this rally to finish. Wait for an opening to angle the ball.`
          : t`They can win here. Return with the middle of your paddle for control.`,
  };
}

export function pongCoachTip(
  position: string,
  viewer: GameSide
): GameCoachTip | null {
  const state = pongPositionCodec.decode(position);
  if (
    !state ||
    state.phase === 'completed' ||
    (viewer !== 'white' && viewer !== 'black')
  )
    return null;
  const own = viewer === 'white' ? 'left' : 'right';
  return matchPoint(state, own) ?? rallyTip(state, own);
}

function rallyTip(state: PongState, own: PongSide): GameCoachTip {
  const speed = Math.hypot(state.ball.vx, state.ball.vy);
  const returns = Math.round(
    (speed - PONG_CONFIG.ballSpeed) / PONG_CONFIG.hitAcceleration
  );
  if (returns >= 3)
    return {
      topic: 'paddleRally',
      mood: 'pleased',
      message:
        state.variant?.scoring === 'rally'
          ? t`This rally is worth ${pointValue(state)} points. Keep your returns steady.`
          : state.variant?.spin
            ? t`Watch the curve. A moving paddle adds spin.`
            : t`The ball is faster now. Move as soon as you see the angle.`,
    };
  const advantage = state.score[own] - state.score[otherPongSide(own)];
  if (advantage > 0)
    return {
      topic: 'paddleAhead',
      mood: 'pleased',
      message: t`You're ahead. A hit near the paddle's edge sends a sharper angle.`,
    };
  if (advantage < 0)
    return {
      topic: 'paddleBehind',
      mood: 'kind',
      message: t`Watch the rebound. Aim to meet the ball near the middle of your paddle.`,
    };
  return {
    topic: 'paddleCenter',
    mood: 'calm',
    message: t`Recover to the middle so you can cover either corner.`,
  };
}
