import { PONG_CONFIG } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import {
  otherPongSide,
  type PongSide,
  type PongState,
} from '@product/pong-shared/pong-state';
import {
  effectivePongConfig,
  pointValue,
  winsPointTarget,
} from '@product/pong-shared/pong-variant';
import { t } from '@lingui/core/macro';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';

function matchPoint(state: PongState, own: PongSide): GameCompanionTip | null {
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

export function pongCompanionTip(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  const state = pongPositionCodec.decode(position);
  if (
    !state ||
    state.phase === 'completed' ||
    (viewer !== 'white' && viewer !== 'black')
  )
    return null;
  const own = viewer === 'white' ? 'left' : 'right';
  return advice(state, own);
}
function advice(state: PongState, own: PongSide): GameCompanionTip {
  if (state.variant?.scoring === 'survival')
    return {
      topic: 'paddleRally',
      mood: 'pleased',
      message: t`You share lives. Return toward the middle to help your partner.`,
      quiet: state.phase === 'playing',
    };
  if (state.variant?.arcade?.held)
    return {
      topic: 'paddleRally',
      mood: 'pleased',
      message: t`Move high or low to aim before release.`,
      quiet: true,
    };
  const tip = matchPoint(state, own) ?? rallyTip(state, own);
  if (state.phase === 'playing') return { ...tip, quiet: true };
  return state.score.left + state.score.right === 0
    ? { ...tip, opening: true }
    : tip;
}

function arenaRallyMessage(state: PongState): string | null {
  switch (state.variant?.arena) {
    case 'bumpers':
      return t`Bank shots off the bumpers to catch your opponent off guard.`;
    case 'portals':
      return t`Watch the linked portal exit when the ball warps across mid-court.`;
    case 'barriers':
      return t`Look for the gap as the center walls slide past each other.`;
    case 'vortex':
      return t`Anticipate the swirl as the ball crosses the center vortex.`;
    default:
      return null;
  }
}

function rallyTip(state: PongState, own: PongSide): GameCompanionTip {
  const effective = effectivePongConfig(PONG_CONFIG, state.variant);
  const speed = Math.hypot(state.ball.vx, state.ball.vy);
  const returns =
    state.stats?.rally ??
    Math.round(
      (speed - effective.ballSpeed) / Math.max(1, effective.hitAcceleration)
    );
  if (returns >= 3) {
    const arenaMessage = arenaRallyMessage(state);
    return {
      topic: 'paddleRally',
      mood: 'pleased',
      message:
        state.variant?.scoring === 'rally'
          ? t`This rally is worth ${pointValue(state)} points. Keep your returns steady.`
          : (arenaMessage ??
            (state.variant?.spin
              ? t`Watch the curve. A moving paddle adds spin.`
              : t`The ball is faster now. Move as soon as you see the angle.`)),
    };
  }
  return scoreboardTip(state, own);
}

function scoreboardTip(state: PongState, own: PongSide): GameCompanionTip {
  const advantage = state.score[own] - state.score[otherPongSide(own)];
  const wonLastPoint = state.servingToward !== own;
  if (advantage > 0)
    return {
      topic: 'paddleAhead',
      mood: 'pleased',
      quiet: true,
      message: wonLastPoint
        ? t`You're ahead. A hit near the paddle's edge sends a sharper angle.`
        : t`You still have the lead. Settle back in the middle for the next return.`,
    };
  if (advantage < 0)
    return {
      topic: 'paddleBehind',
      mood: 'kind',
      quiet: true,
      message: wonLastPoint
        ? t`You closed the gap. Get back to center after each return.`
        : t`Watch the rebound. Aim to meet the ball near the middle of your paddle.`,
    };
  return {
    topic: 'paddleCenter',
    mood: 'calm',
    quiet: true,
    message:
      state.feedback.points === 0
        ? t`Recover to the middle so you can cover either corner.`
        : t`All square. Track the first bounce before committing to a corner.`,
  };
}
