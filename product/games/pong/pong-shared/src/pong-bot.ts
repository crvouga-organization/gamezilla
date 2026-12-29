import { assert } from '@platform/assert-shared/singleton';
import type { SimulationContext } from '@platform/turn-game-shared/simulation';
import { movePongBall } from './pong-collisions';
import type { PongConfig } from './pong-config';
import type { PongBall, PongInput, PongSide, PongState } from './pong-state';
import {
  curveFlight,
  effectivePongConfig,
  effectiveSpinEnabled,
} from './pong-variant';

export type PongDifficulty = 'easy' | 'medium' | 'hard';
const LEVELS = {
  easy: {
    reactionMs: 260,
    error: 112,
    anticipation: 0.25,
    lookaheadTicks: 0,
    edgeBias: 0,
  },
  medium: {
    reactionMs: 160,
    error: 46,
    anticipation: 0.72,
    lookaheadTicks: 24,
    edgeBias: 0.15,
  },
  hard: {
    reactionMs: 80,
    error: 10,
    anticipation: 1,
    lookaheadTicks: 54,
    edgeBias: 0.34,
  },
} as const;

function reflectedY(y: number, config: PongConfig): number {
  const span = config.height - config.ballRadius * 2;
  const period = 2 * span;
  assert.positive(period, 'reflected court period must be positive');
  const wrapped = (((y - config.ballRadius) % period) + period) % period;
  return config.ballRadius + (wrapped <= span ? wrapped : period - wrapped);
}

function baselineCrossY(
  before: PongBall,
  after: PongBall,
  side: PongSide,
  face: number
): number | null {
  const crossed =
    side === 'left'
      ? after.x <= face && before.vx < 0
      : after.x >= face && before.vx > 0;
  if (!crossed) return null;
  const span = after.x - before.x;
  let frac = 1;
  if (Math.abs(span) > 1e-6) {
    assert.ok(span !== 0, 'crossing span must be non-zero');
    frac = (face - before.x) / span;
  }
  return before.y + (after.y - before.y) * Math.max(0, Math.min(1, frac));
}

function stepPrediction(
  probe: {
    readonly ball: PongBall;
    readonly curve: number;
    readonly arenaTick: number;
    readonly warpCooldown: number;
    readonly contacts: number;
  },
  state: PongState,
  effective: PongConfig,
  parked: PongState['paddles']
) {
  const spinOn = effectiveSpinEnabled(state.variant);
  assert.positive(effective.tickRate, 'pong tickRate must be positive');
  return movePongBall(
    curveFlight(probe.ball, probe.curve, effective, state.variant),
    effective,
    {
      before: parked,
      after: parked,
      curve: spinOn ? probe.curve : undefined,
      arena: state.variant?.arena,
      arenaTick: probe.arenaTick,
      warpCooldown: probe.warpCooldown,
      contacts: probe.contacts,
    },
    1 / effective.tickRate
  );
}

function initialProbe(state: PongState) {
  return {
    ball: state.ball,
    curve: state.variant?.curve ?? 0,
    warpCooldown: state.variant?.warpCooldown ?? 0,
    arenaTick: state.variant?.arenaTick ?? 0,
    contacts: state.variant?.obstacles ?? 0,
  };
}

function predictImpactY(
  state: PongState,
  side: PongSide,
  effective: PongConfig,
  lookaheadTicks: number
): number | null {
  if (lookaheadTicks <= 0 || state.phase !== 'playing') return null;
  const offset = effective.paddleWidth / 2 + effective.ballRadius;
  const face =
    side === 'left'
      ? effective.paddleInset + offset
      : effective.width - effective.paddleInset - offset;
  let probe = initialProbe(state);
  const parked = {
    left: { ...state.paddles.left, y: -effective.height },
    right: { ...state.paddles.right, y: -effective.height },
  };
  const tickStep = state.variant?.arena === 'barriers' ? 1 : 0;
  for (let i = 0; i < lookaheadTicks; i++) {
    const stepped = {
      ...probe,
      arenaTick: probe.arenaTick + tickStep,
      warpCooldown: Math.max(0, probe.warpCooldown - 1),
    };
    const next = stepPrediction(stepped, state, effective, parked);
    const hit = baselineCrossY(probe.ball, next.ball, side, face);
    if (hit !== null) return hit;
    if (next.scorer !== null) return next.ball.y;
    probe = {
      ball: next.ball,
      curve: next.curve,
      arenaTick: stepped.arenaTick,
      warpCooldown: next.warpCooldown,
      contacts: probe.contacts + next.obstacles,
    };
  }
  return null;
}

function aimDestination(
  state: PongState,
  side: PongSide,
  effective: PongConfig,
  level: { anticipation: number; lookaheadTicks: number; edgeBias: number }
): number {
  const toward = side === 'left' ? state.ball.vx < 0 : state.ball.vx > 0;
  if (!toward) return effective.height / 2;
  const complexFlight =
    state.variant?.arena !== undefined || effectiveSpinEnabled(state.variant);
  const simulated = complexFlight
    ? predictImpactY(state, side, effective, level.lookaheadTicks)
    : null;
  const face =
    side === 'left'
      ? effective.paddleInset
      : effective.width - effective.paddleInset;
  const time = Math.max(0, (face - state.ball.x) / state.ball.vx);
  const linear = reflectedY(
    state.ball.y + state.ball.vy * time * level.anticipation,
    effective
  );
  const opponentY = state.paddles[side === 'left' ? 'right' : 'left'].y;
  const attackSign = opponentY < effective.height / 2 ? -1 : 1;
  return (
    (simulated ?? linear) +
    attackSign * (effective.paddleHeight / 2) * level.edgeBias
  );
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

function urgentBall(state: PongState, side: PongSide) {
  const extra = state.variant?.arcade?.extra;
  if (!extra) return state;
  const arrival = (ball: PongBall) => {
    if (ball.vx === 0) return Infinity;
    const distance = side === 'left' ? -ball.x : 1200 - ball.x;
    const time = distance / ball.vx;
    return time > 0 ? time : Infinity;
  };
  return arrival(extra) < arrival(state.ball)
    ? { ...state, ball: extra }
    : state;
}
export function pongBot(
  config: PongConfig,
  side: PongSide,
  difficulty: PongDifficulty
) {
  const perfect = {
    reactionMs: 0,
    error: 0,
    anticipation: 1,
    lookaheadTicks: 160,
    edgeBias: 0,
  } as const;
  const reactionTicks = pongReactionTicks(config, difficulty);
  return (state: PongState, context: SimulationContext): PongInput => {
    const training = state.variant?.training;
    const level =
      training === 'unbeatable'
        ? perfect
        : training === 'casual'
          ? LEVELS.easy
          : LEVELS[difficulty];
    const interval =
      training === 'unbeatable'
        ? 1
        : training === 'casual'
          ? pongReactionTicks(config, 'easy')
          : reactionTicks;
    if ((context.tick - 1) % interval !== 0) return state.paddles[side].input;
    const effective = effectivePongConfig(config, state.variant);
    const destination = aimDestination(
      urgentBall(state, side),
      side,
      effective,
      level
    );
    assert.positive(effective.height, 'pong court height must be positive');
    const target = Math.max(
      0,
      Math.min(
        1,
        (destination + (context.random() * 2 - 1) * level.error) /
          effective.height
      )
    );
    return { kind: 'target', target };
  };
}
