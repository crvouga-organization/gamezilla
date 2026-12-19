import type {
  SimulationContext,
  SimulationInput,
  SimulationStep,
} from '@pkgs/turn-game-shared-ts/simulation';
import { movePongBall } from './pong-collisions';
import type { PongConfig } from './pong-config';
import { advancePongPaddle } from './pong-paddle';
import {
  otherPongSide,
  PONG_NEUTRAL_INPUT,
  PONG_SIDES,
  type PongInput,
  type PongPaddle,
  type PongSide,
  type PongState,
} from './pong-state';
import {
  afterReturns,
  curveFlight,
  effectivePongConfig,
  effectiveSpinEnabled,
  pointValue,
  winsPointTarget,
} from './pong-variant';

function movePaddle(
  paddle: PongPaddle,
  config: PongConfig,
  context: SimulationContext
): PongPaddle {
  const input =
    context.tick - paddle.inputTick > config.inputLeaseTicks
      ? PONG_NEUTRAL_INPUT
      : paddle.input;
  return advancePongPaddle(paddle, input, config, context.deltaMs);
}

function movePaddles(
  state: PongState,
  inputs: readonly SimulationInput<PongInput>[],
  config: PongConfig,
  context: SimulationContext
): PongState['paddles'] {
  const paddles = { ...state.paddles };
  for (const input of inputs) {
    if (input.playerId !== 'left' && input.playerId !== 'right')
      throw new Error('unknown Pong side');
    if (input.value.kind === 'serve') continue;
    paddles[input.playerId] = {
      ...paddles[input.playerId],
      input: input.value,
      inputTick: context.tick,
    };
  }
  for (const side of PONG_SIDES)
    paddles[side] = movePaddle(paddles[side], config, context);
  return paddles;
}

function serve(
  state: PongState,
  config: PongConfig,
  context: SimulationContext
): PongState {
  const slope =
    (context.random() < 0.5 ? -1 : 1) * (0.2 + context.random() * 0.4);
  const horizontal = config.ballSpeed / Math.sqrt(1 + slope * slope);
  return {
    ...state,
    ...(state.variant && { variant: { ...state.variant, rally: 0 } }),
    phase: 'playing',
    countdown: 0,
    ball: {
      x: config.width / 2,
      y: config.height / 2,
      vx: state.servingToward === 'left' ? -horizontal : horizontal,
      vy: horizontal * slope,
    },
    feedback: { ...state.feedback, serves: state.feedback.serves + 1 },
  };
}

function scorePoint(
  state: PongState,
  side: PongSide,
  config: PongConfig
): PongState {
  const score = {
    ...state.score,
    [side]: state.score[side] + pointValue(state),
  };
  const winner = winsPointTarget(state, side, score[side]) ? side : null;
  const resetVariant = state.variant
    ? (() => {
        const { warpCooldown: _oldCooldown, ...rest } = state.variant;
        return { ...rest, curve: 0 };
      })()
    : undefined;
  return {
    ...state,
    score,
    ...(resetVariant && { variant: resetVariant }),
    winner,
    phase: winner === null ? 'countdown' : 'completed',
    countdown: winner === null ? config.serveTicks : 0,
    servingToward: otherPongSide(side),
    ball: { x: config.width / 2, y: config.height / 2, vx: 0, vy: 0 },
    feedback: { ...state.feedback, points: state.feedback.points + 1 },
  };
}

function requestedServe(
  state: PongState,
  inputs: readonly SimulationInput<PongInput>[]
) {
  return (
    state.variant?.spin &&
    inputs.some(
      ({ playerId, value }) =>
        playerId === otherPongSide(state.servingToward) &&
        value.kind === 'serve' &&
        value.point === state.feedback.points
    )
  );
}

function advancePlaying(
  state: PongState,
  paddles: PongState['paddles'],
  effective: PongConfig,
  deltaMs: number
): PongState {
  const variant = state.variant;
  const arenaTick =
    variant?.arena === 'barriers' ? (variant.arenaTick ?? 0) + 1 : 0;
  const preCooldown =
    variant?.arena === 'portals'
      ? Math.max(0, (variant.warpCooldown ?? 0) - 1)
      : 0;
  const motion = movePongBall(
    curveFlight(state.ball, variant?.curve ?? 0, effective, variant),
    effective,
    {
      before: state.paddles,
      after: paddles,
      curve: effectiveSpinEnabled(variant) ? (variant?.curve ?? 0) : undefined,
      arena: variant?.arena,
      arenaTick,
      warpCooldown: preCooldown,
    },
    deltaMs / 1000
  );
  const updated: PongState = {
    ...state,
    paddles,
    ball: motion.ball,
    ...(variant && {
      variant: afterReturns(variant, motion.paddles, motion.curve, {
        obstacles: motion.obstacles,
        arenaTick,
        warpCooldown: motion.warpCooldown,
      }),
    }),
    feedback: {
      ...state.feedback,
      walls: state.feedback.walls + motion.walls,
      paddles: state.feedback.paddles + motion.paddles,
    },
  };
  return motion.scorer === null
    ? updated
    : scorePoint(updated, motion.scorer, effective);
}

export function createPongStep(
  config: PongConfig
): SimulationStep<PongState, PongInput> {
  return (state, inputs, context) => {
    if (state.phase === 'completed') return state;
    if (Math.abs(context.deltaMs - 1000 / config.tickRate) > 1e-9)
      throw new Error('Pong requires its configured fixed timestep');
    const effective = effectivePongConfig(config, state.variant);
    const paddles = movePaddles(state, inputs, effective, context);
    if (state.phase === 'countdown') {
      const waiting = {
        ...state,
        paddles,
        countdown: Math.max(0, state.countdown - 1),
      };
      return waiting.countdown === 0 || requestedServe(state, inputs)
        ? serve(waiting, effective, context)
        : waiting;
    }
    return advancePlaying(state, paddles, effective, context.deltaMs);
  };
}
