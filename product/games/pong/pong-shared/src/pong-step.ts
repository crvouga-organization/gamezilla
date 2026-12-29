import { assert } from '@platform/assert-shared/singleton';
import type {
  SimulationContext,
  SimulationInput,
  SimulationStep,
} from '@platform/turn-game-shared/simulation';
import {
  aimHeld,
  fitPaddles,
  freshArcade,
  paddleSize,
  recordFlight,
  resolveArcade,
} from './pong-arcade';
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
    paddles[side] = movePaddle(
      paddles[side],
      {
        ...config,
        paddleHeight: paddleSize(
          config.paddleHeight,
          state.variant?.arcade,
          side
        ),
      },
      context
    );
  return paddles;
}

function serve(
  state: PongState,
  config: PongConfig,
  context: SimulationContext
): PongState {
  const slope =
    (context.random() < 0.5 ? -1 : 1) * (0.2 + context.random() * 0.4);
  const slopeNorm = Math.sqrt(1 + slope * slope);
  assert.positive(slopeNorm, 'serve slope norm must be positive');
  const horizontal = config.ballSpeed / slopeNorm;
  return {
    ...state,
    ...(state.variant && { variant: { ...state.variant, rally: 0 } }),
    ...(state.stats && { stats: { ...state.stats, rally: 0, impact: 0 } }),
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
  const survival = state.variant?.scoring === 'survival';
  const finished = survival
    ? state.feedback.points + 1 >= state.targetScore
    : winsPointTarget(state, side, score[side]);
  const winner =
    !survival && winsPointTarget(state, side, score[side]) ? side : null;
  const resetVariant = state.variant
    ? (() => {
        const {
          warpCooldown: _oldCooldown,
          obstacles: _oldContacts,
          ...rest
        } = state.variant;
        const a = rest.arcade;
        return {
          ...rest,
          ...(a && {
            arcade: {
              ...freshArcade(a.frequency),
              index: a.index,
              clock: a.clock,
            },
          }),
          curve: 0,
        };
      })()
    : undefined;
  return {
    ...state,
    score,
    ...(resetVariant && { variant: resetVariant }),
    winner,
    phase: !finished ? 'countdown' : 'completed',
    countdown: !finished ? config.serveTicks : 0,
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

function flights(
  state: PongState,
  paddles: PongState['paddles'],
  effective: PongConfig,
  deltaMs: number
) {
  const variant = state.variant;
  const arenaTick =
    variant?.arena === 'barriers' ? (variant.arenaTick ?? 0) + 1 : 0;
  const preCooldown =
    variant?.arena === 'portals'
      ? Math.max(0, (variant.warpCooldown ?? 0) - 1)
      : 0;
  const a = variant?.arcade;
  const heights = {
    left: paddleSize(effective.paddleHeight, a, 'left'),
    right: paddleSize(effective.paddleHeight, a, 'right'),
  };
  const seconds = (deltaMs / 1000) * (a?.active === 'slow' ? 0.55 : 1);
  const extra = a?.extra;
  const second = extra
    ? movePongBall(
        curveFlight(
          { x: extra.x, y: extra.y, vx: extra.vx, vy: extra.vy },
          0,
          effective,
          variant
        ),
        effective,
        {
          before: state.paddles,
          after: paddles,
          heights,
          arena: variant?.arena,
          arenaTick,
          warpCooldown: Math.max(0, extra.cooldown - 1),
          contacts: variant?.obstacles,
        },
        seconds
      )
    : null;
  const motion = movePongBall(
    curveFlight(state.ball, variant?.curve ?? 0, effective, variant),
    effective,
    {
      heights,
      before: state.paddles,
      after: paddles,
      curve: effectiveSpinEnabled(variant) ? (variant?.curve ?? 0) : undefined,
      arena: variant?.arena,
      arenaTick,
      warpCooldown: preCooldown,
      contacts: variant?.obstacles,
    },
    seconds
  );
  return { motion, second, arenaTick };
}
function advancePlaying(
  state: PongState,
  paddles: PongState['paddles'],
  effective: PongConfig,
  deltaMs: number
): PongState {
  const variant = state.variant;
  const a = variant?.arcade;
  const { motion, second, arenaTick } = flights(
    state,
    paddles,
    effective,
    deltaMs
  );
  const hits = motion.paddles + (second?.paddles ?? 0);
  const updated: PongState = {
    ...state,
    paddles,
    ball: motion.ball,
    ...(variant && {
      variant: afterReturns(
        a && second
          ? {
              ...variant,
              arcade: {
                ...a,
                extra: { ...second.ball, cooldown: second.warpCooldown },
              },
            }
          : variant,
        hits,
        motion.curve,
        {
          obstacles: motion.obstacles + (second?.obstacles ?? 0),
          arenaTick,
          warpCooldown: motion.warpCooldown,
        }
      ),
    }),
    feedback: {
      ...state.feedback,
      walls: state.feedback.walls + motion.walls + (second?.walls ?? 0),
      paddles: state.feedback.paddles + hits,
    },
  };
  return finishFlight(updated, effective, { hits, motion, second });
}
function finishFlight(
  updated: PongState,
  effective: PongConfig,
  {
    hits,
    motion,
    second,
  }: Pick<ReturnType<typeof flights>, 'motion' | 'second'> & { hits: number }
) {
  const resolved = resolveArcade(
    updated,
    effective,
    motion.paddles,
    motion.scorer
  );
  const scorer = resolved.scorer ?? second?.scorer ?? null;
  const tracked = recordFlight(
    resolved.state,
    { hit: hits, collected: resolved.collected, scorer, second },
    effective
  );
  return scorer
    ? fitPaddles(scorePoint(tracked, scorer, effective), effective)
    : tracked;
}

export function createPongStep(
  config: PongConfig
): SimulationStep<PongState, PongInput> {
  return (state, inputs, context) => {
    if (state.phase === 'completed') return state;
    assert.positive(config.tickRate, 'pong tickRate must be positive');
    if (
      !Number.isFinite(context.deltaMs) ||
      Math.abs(context.deltaMs - 1000 / config.tickRate) > 1e-9
    )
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
    if (state.stats?.freeze)
      return {
        ...state,
        paddles,
        stats: { ...state.stats, freeze: state.stats.freeze - 1 },
      };
    if (state.variant?.arcade?.held)
      return aimHeld({ ...state, paddles }, effective);
    return advancePlaying(state, paddles, effective, context.deltaMs);
  };
}
