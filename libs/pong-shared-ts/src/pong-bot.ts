import type { SimulationContext } from '@pkgs/turn-game-shared-ts/simulation';
import type { PongConfig } from './pong-config';
import {
  otherPongSide,
  type PongInput,
  type PongSide,
  type PongState,
} from './pong-state';
import { curveFlight } from './pong-variant';

export type PongDifficulty = 'easy' | 'medium' | 'hard';
const LEVELS = {
  easy: { reactionMs: 260, error: 96, anticipate: false, sharpen: false },
  medium: { reactionMs: 160, error: 44, anticipate: true, sharpen: false },
  hard: { reactionMs: 80, error: 8, anticipate: true, sharpen: true },
} as const;

function clampTarget(y: number, config: PongConfig): number {
  return Math.max(0, Math.min(1, y / config.height));
}

function reflectedY(y: number, config: PongConfig): number {
  const span = config.height - config.ballRadius * 2;
  const wrapped =
    (((y - config.ballRadius) % (2 * span)) + 2 * span) % (2 * span);
  return config.ballRadius + (wrapped <= span ? wrapped : 2 * span - wrapped);
}

function paddleFaceX(side: PongSide, config: PongConfig): number {
  const center =
    side === 'left' ? config.paddleInset : config.width - config.paddleInset;
  const sign = side === 'left' ? 1 : -1;
  return center + sign * (config.paddleWidth / 2 + config.ballRadius);
}

function bounceWalls(
  y: number,
  vy: number,
  curve: number,
  config: PongConfig
): { readonly y: number; readonly vy: number; readonly curve: number } {
  const minY = config.ballRadius;
  const maxY = config.height - config.ballRadius;
  if (y < minY) return { y: minY + (minY - y), vy: -vy, curve: -curve };
  if (y > maxY) return { y: maxY - (y - maxY), vy: -vy, curve: -curve };
  return { y, vy, curve };
}

function simulateCurvedIntercept(
  state: PongState,
  side: PongSide,
  faceX: number,
  config: PongConfig
): { readonly y: number; readonly time: number } {
  const dt = 1 / config.tickRate;
  const approxTicks =
    Math.ceil(
      (Math.abs(faceX - state.ball.x) / Math.max(1, Math.abs(state.ball.vx))) *
        config.tickRate *
        1.6
    ) + 4;
  const maxSteps = Math.min(300, Math.max(1, approxTicks));
  let ball = state.ball;
  let activeCurve = state.variant?.curve ?? 0;
  for (let step = 0; step < maxSteps; step += 1) {
    const curved = curveFlight(ball, activeCurve, config);
    const nextX = curved.x + curved.vx * dt;
    const bounded = bounceWalls(
      curved.y + curved.vy * dt,
      curved.vy,
      activeCurve,
      config
    );
    const crossed = side === 'left' ? nextX <= faceX : nextX >= faceX;
    if (crossed) {
      const dx = nextX - curved.x;
      const frac =
        Math.abs(dx) > 1e-9
          ? Math.max(0, Math.min(1, (faceX - curved.x) / dx))
          : 0;
      const y = curved.y + (bounded.y - curved.y) * frac;
      return {
        y: reflectedY(y, config),
        time: (step + frac) * dt,
      };
    }
    ball = { x: nextX, y: bounded.y, vx: curved.vx, vy: bounded.vy };
    activeCurve = bounded.curve;
  }
  const remaining = Math.max(
    0,
    (faceX - ball.x) / (ball.vx === 0 ? 1 : ball.vx)
  );
  return {
    y: reflectedY(ball.y + ball.vy * remaining, config),
    time: maxSteps * dt + remaining,
  };
}

function predictIntercept(
  state: PongState,
  side: PongSide,
  config: PongConfig
): { readonly y: number; readonly time: number } {
  const faceX = paddleFaceX(side, config);
  const curve = state.variant?.spin ? state.variant.curve : 0;
  if (curve !== 0) return simulateCurvedIntercept(state, side, faceX, config);
  const time = Math.max(0, (faceX - state.ball.x) / state.ball.vx);
  return {
    y: reflectedY(state.ball.y + state.ball.vy * time, config),
    time,
  };
}

function hardAimY(
  state: PongState,
  side: PongSide,
  intercept: { readonly y: number; readonly time: number },
  config: PongConfig
): number {
  const rivalY = state.paddles[otherPongSide(side)].y;
  const shootDown = rivalY <= config.height / 2;
  const aimDir = shootDown ? 1 : -1;
  const maxOffset = config.paddleHeight * 0.34;
  const minCenter = config.paddleHeight / 2;
  const maxCenter = config.height - minCenter;
  if (state.variant?.spin && intercept.time <= 0.28) {
    const scale = intercept.time > 0.09 ? 0.44 : 0.18;
    const spinAim = intercept.y - aimDir * config.paddleHeight * scale;
    return Math.max(minCenter, Math.min(maxCenter, spinAim));
  }
  const desired = intercept.y - aimDir * maxOffset;
  return Math.max(minCenter, Math.min(maxCenter, desired));
}

function deceptiveServe(
  state: PongState,
  side: PongSide,
  config: PongConfig
): PongInput | null {
  if (state.phase !== 'countdown' || !state.variant?.spin) return null;
  if (side === state.servingToward) return null;
  const window = Math.max(1, config.serveTicks - 12);
  const triggerAt = 6 + ((state.feedback.points * 29 + 11) % window);
  return state.countdown <= triggerAt
    ? { kind: 'serve', point: state.feedback.points }
    : null;
}

export function pongReactionTicks(
  config: PongConfig,
  difficulty: PongDifficulty
): number {
  return Math.max(
    1,
    Math.ceil((LEVELS[difficulty].reactionMs * config.tickRate) / 1000)
  );
}

export function pongBot(
  config: PongConfig,
  side: PongSide,
  difficulty: PongDifficulty
) {
  const level = LEVELS[difficulty];
  const reactionTicks = pongReactionTicks(config, difficulty);
  return (state: PongState, context: SimulationContext): PongInput => {
    if ((context.tick - 1) % reactionTicks !== 0)
      return state.paddles[side].input;
    if (level.sharpen) {
      const earlyServe = deceptiveServe(state, side, config);
      if (earlyServe !== null) return earlyServe;
    }
    const toward =
      state.phase === 'playing' &&
      (side === 'left' ? state.ball.vx < 0 : state.ball.vx > 0);
    if (!toward) return { kind: 'target', target: 0.5 };
    const intercept = level.anticipate
      ? predictIntercept(state, side, config)
      : { y: state.ball.y, time: 0 };
    const aimY = level.sharpen
      ? hardAimY(state, side, intercept, config)
      : intercept.y;
    const jitter = (context.random() * 2 - 1) * level.error;
    return { kind: 'target', target: clampTarget(aimY + jitter, config) };
  };
}
