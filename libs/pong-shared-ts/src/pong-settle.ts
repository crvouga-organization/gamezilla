import { paddleSize } from './pong-arcade';
import type { PongConfig } from './pong-config';
import type { PongState } from './pong-state';
import { effectivePongConfig } from './pong-variant';

function samePlay(a: PongState, b: PongState): boolean {
  return (
    a.phase === b.phase &&
    a.feedback.points === b.feedback.points &&
    a.feedback.serves === b.feedback.serves
  );
}

const UNSEEN_OFFSET = 0.5;

const eased = (now: number, before: number, after: number, weight: number) =>
  Math.abs(before - after) < UNSEEN_OFFSET
    ? now
    : now + (before - after) * weight;

const within = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value));

export function createPongSettle(config: PongConfig) {
  const r = config.ballRadius;
  return (
    state: PongState,
    shown: PongState,
    corrected: PongState,
    weight: number
  ): PongState => {
    const height = effectivePongConfig(config, state.variant).paddleHeight;
    const half = (side: 'left' | 'right') =>
      paddleSize(height, state.variant?.arcade, side) / 2;
    const shift = (now: number, before: number, after: number) =>
      eased(now, before, after, weight);
    const paddle = (side: 'left' | 'right') => ({
      ...state.paddles[side],
      y: within(
        shift(
          state.paddles[side].y,
          shown.paddles[side].y,
          corrected.paddles[side].y
        ),
        half(side),
        config.height - half(side)
      ),
    });
    const paddles = { left: paddle('left'), right: paddle('right') };
    if (!samePlay(state, shown) || !samePlay(state, corrected))
      return { ...state, paddles };
    return {
      ...state,
      paddles,
      ball: {
        ...state.ball,
        x: within(
          shift(state.ball.x, shown.ball.x, corrected.ball.x),
          -r,
          config.width + r
        ),
        y: within(
          shift(state.ball.y, shown.ball.y, corrected.ball.y),
          r,
          config.height - r
        ),
      },
    };
  };
}
