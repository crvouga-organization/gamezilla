import { assert } from '@platform/assert-shared/singleton';
import { type Arcade, freshArcade } from './pong-arcade';
import {
  PONG_ARENAS,
  type PongArena,
  pongArenaGeometry,
  vortexCurveDelta,
} from './pong-arena';
import type { PongConfig } from './pong-config';
import {
  otherPongSide,
  type PongBall,
  type PongSide,
  type PongState,
} from './pong-state';

const PONG_SCORINGS = ['classic', 'deuce', 'rally', 'survival'] as const;
type PongScoring = (typeof PONG_SCORINGS)[number];

const PONG_PACES = ['classic', 'chill', 'turbo'] as const;
type PongPace = (typeof PONG_PACES)[number];

const PONG_PADDLE_SIZES = ['classic', 'large', 'small'] as const;
type PongPaddleSize = (typeof PONG_PADDLE_SIZES)[number];

export type PongVariant = {
  readonly arcade?: Arcade | undefined;
  readonly training?: 'casual' | 'unbeatable' | undefined;
  readonly acceleration?: 'flat' | 'fast' | undefined;
  readonly spin: boolean;
  readonly scoring: PongScoring;
  readonly curve: number;
  readonly rally: number;
  readonly best: number;
  readonly arena?: PongArena | undefined;
  readonly pace?: PongPace | undefined;
  readonly paddle?: PongPaddleSize | undefined;
  readonly superSpin?: boolean | undefined;
  readonly arenaTick?: number | undefined;
  readonly warpCooldown?: number | undefined;
  readonly obstacles?: number | undefined;
};

type VariantChoice = Pick<
  PongVariant,
  | 'arcade'
  | 'training'
  | 'acceleration'
  | 'spin'
  | 'scoring'
  | 'arena'
  | 'pace'
  | 'paddle'
  | 'superSpin'
>;

function isNonClassicArena(
  arena: PongArena | undefined
): arena is Exclude<PongArena, 'classic'> {
  return arena !== undefined && arena !== 'classic';
}

function isNonClassicPace(
  pace: PongPace | undefined
): pace is Exclude<PongPace, 'classic'> {
  return pace !== undefined && pace !== 'classic';
}

function isNonClassicPaddle(
  paddle: PongPaddleSize | undefined
): paddle is Exclude<PongPaddleSize, 'classic'> {
  return paddle !== undefined && paddle !== 'classic';
}

function hasCustomVariant(choice: VariantChoice): boolean {
  return (
    choice.arcade !== undefined ||
    choice.training !== undefined ||
    choice.acceleration !== undefined ||
    choice.spin ||
    choice.scoring !== 'classic' ||
    isNonClassicArena(choice.arena) ||
    isNonClassicPace(choice.pace) ||
    isNonClassicPaddle(choice.paddle) ||
    choice.superSpin === true
  );
}

export function freshVariant(choice: VariantChoice): PongVariant | undefined {
  if (!hasCustomVariant(choice)) return undefined;
  const spin = choice.spin || choice.superSpin === true;
  return {
    ...(choice.arcade && { arcade: freshArcade(choice.arcade.frequency) }),
    ...(choice.training && { training: choice.training }),
    ...(choice.acceleration && { acceleration: choice.acceleration }),
    spin,
    scoring: choice.scoring,
    curve: 0,
    rally: 0,
    best: 0,
    ...(isNonClassicArena(choice.arena) && { arena: choice.arena }),
    ...(isNonClassicPace(choice.pace) && { pace: choice.pace }),
    ...(isNonClassicPaddle(choice.paddle) && { paddle: choice.paddle }),
    ...(choice.superSpin === true && { superSpin: true }),
  };
}

function withVariant(state: PongState, choice: VariantChoice): PongState {
  const variant = freshVariant(choice);
  return variant ? { ...state, variant } : state;
}

export function configurePong(
  state: PongState,
  choice: string
): PongState | null {
  if (
    state.phase !== 'countdown' ||
    state.feedback.serves ||
    state.feedback.points
  )
    return null;
  if (/^[1-9][0-9]?$/.test(choice))
    return { ...state, targetScore: Number(choice) };
  return applyMode(state, choice);
}

function currentChoice(variant: PongVariant | undefined): VariantChoice {
  return {
    arcade: variant?.arcade,
    training: variant?.training,
    acceleration: variant?.acceleration,
    spin: variant?.spin ?? false,
    scoring: variant?.scoring ?? 'classic',
    arena: variant?.arena,
    pace: variant?.pace,
    paddle: variant?.paddle,
    superSpin: variant?.superSpin,
  };
}

function matchChoice<T extends string>(
  choice: string,
  prefix: string,
  allowed: readonly T[]
): T | null {
  if (!choice.startsWith(prefix)) return null;
  const value = choice.slice(prefix.length);
  for (const item of allowed) if (item === value) return item;
  return null;
}

function applyReturnChoice(
  base: PongState,
  current: VariantChoice,
  choice: string
): PongState | null {
  if (choice === 'returns=classic')
    return withVariant(base, { ...current, spin: false, superSpin: undefined });
  if (choice === 'returns=spin')
    return withVariant(base, { ...current, spin: true, superSpin: undefined });
  if (choice === 'returns=hyper')
    return withVariant(base, { ...current, spin: true, superSpin: true });
  return null;
}

function applyMode(state: PongState, choice: string): PongState | null {
  const { variant, ...base } = state;
  const current = currentChoice(variant);
  const training = matchChoice(choice, 'training=', [
    'auto',
    'casual',
    'unbeatable',
  ] as const);
  if (training)
    return withVariant(base, {
      ...current,
      training: training === 'auto' ? undefined : training,
    });
  const frequency = matchChoice(choice, 'powers=', [
    'off',
    'standard',
    'mayhem',
  ] as const);
  if (frequency)
    return withVariant(base, {
      ...current,
      arcade: frequency === 'off' ? undefined : freshArcade(frequency),
    });
  const acceleration = matchChoice(choice, 'acceleration=', [
    'normal',
    'flat',
    'fast',
  ] as const);
  if (acceleration)
    return withVariant(base, {
      ...current,
      acceleration: acceleration === 'normal' ? undefined : acceleration,
    });
  return applyCourt(base, current, choice);
}
function applyCourt(base: PongState, current: VariantChoice, choice: string) {
  const returns = applyReturnChoice(base, current, choice);
  if (returns !== null) return returns;
  const scoring = matchChoice(choice, 'scoring=', PONG_SCORINGS);
  if (scoring !== null) return withVariant(base, { ...current, scoring });
  const arena = matchChoice(choice, 'arena=', PONG_ARENAS);
  if (arena !== null)
    return withVariant(base, {
      ...current,
      arena: arena === 'classic' ? undefined : arena,
    });
  const pace = matchChoice(choice, 'pace=', PONG_PACES);
  if (pace !== null)
    return withVariant(base, {
      ...current,
      pace: pace === 'classic' ? undefined : pace,
    });
  const paddle = matchChoice(choice, 'paddle=', PONG_PADDLE_SIZES);
  if (paddle !== null)
    return withVariant(base, {
      ...current,
      paddle: paddle === 'classic' ? undefined : paddle,
    });
  return null;
}

export function effectiveSpinEnabled(
  variant: PongVariant | undefined
): boolean {
  return Boolean(
    variant?.arcade?.active === 'curve' ||
      variant?.spin ||
      variant?.arena === 'vortex'
  );
}

function effectiveCurveMultiplier(variant: PongVariant | undefined): number {
  if (variant?.arcade?.active === 'curve' || variant?.superSpin) return 2;
  if (variant?.arena === 'vortex') return 1.5;
  return 1;
}

const PACE_SCALE: Readonly<
  Record<
    PongPace,
    {
      readonly ball: number;
      readonly max: number;
      readonly accel: number;
    }
  >
> = {
  classic: { ball: 1, max: 1, accel: 1 },
  chill: { ball: 0.8, max: 0.8, accel: 0.75 },
  turbo: { ball: 1.25, max: 1.3, accel: 1.5 },
};

const PADDLE_HEIGHT_SCALE: Readonly<Record<PongPaddleSize, number>> = {
  classic: 1,
  large: 4 / 3,
  small: 2 / 3,
};

export function effectivePongConfig(
  config: PongConfig,
  variant: PongVariant | undefined
): PongConfig {
  if (!variant) return config;
  const pace = PACE_SCALE[variant.pace ?? 'classic'];
  const paddleScale = PADDLE_HEIGHT_SCALE[variant.paddle ?? 'classic'];
  const survivalAccel = variant.scoring === 'survival' ? 1.4 : 1;
  const survivalMax = variant.scoring === 'survival' ? 1.25 : 1;
  return {
    ...config,
    paddleHeight: Math.round(config.paddleHeight * paddleScale),
    ballSpeed: Math.round(config.ballSpeed * pace.ball),
    maxBallSpeed: Math.round(config.maxBallSpeed * pace.max * survivalMax),
    hitAcceleration: Math.round(
      (variant.acceleration === 'flat'
        ? 0
        : variant.acceleration === 'fast'
          ? 2
          : 1) *
        config.hitAcceleration *
        pace.accel *
        survivalAccel
    ),
  };
}

function rallyValue(rally: number): number {
  return rally >= 4 ? 3 : rally >= 2 ? 2 : 1;
}

export function pointValue(state: PongState): number {
  return state.variant?.scoring === 'rally'
    ? rallyValue(state.variant.rally)
    : 1;
}

export function winsPointTarget(
  state: PongState,
  side: PongSide,
  points: number
): boolean {
  if (points < state.targetScore) return false;
  return (
    state.variant?.scoring !== 'deuce' ||
    points >= state.score[otherPongSide(side)] + 2 ||
    points >= suddenDeathTarget(state)
  );
}

export function suddenDeathTarget(state: PongState): number {
  return state.targetScore + 5;
}

function optionalCounters(
  arenaTick: number,
  warpCooldown: number,
  obstacles: number
): Pick<PongVariant, 'arenaTick' | 'warpCooldown' | 'obstacles'> {
  return {
    ...(arenaTick > 0 && { arenaTick }),
    ...(warpCooldown > 0 && { warpCooldown }),
    ...(obstacles > 0 && { obstacles }),
  };
}

function resolveCounters(
  variant: PongVariant,
  hits: number,
  extras: {
    readonly obstacles?: number | undefined;
    readonly arenaTick?: number | undefined;
    readonly warpCooldown?: number | undefined;
  }
) {
  const prevObs = variant.obstacles ?? 0;
  const prevTick = variant.arenaTick ?? 0;
  const prevCooldown = variant.warpCooldown ?? 0;
  const obstacles = hits > 0 ? 0 : prevObs + (extras.obstacles ?? 0);
  const arenaTick = extras.arenaTick ?? prevTick;
  const warpCooldown = extras.warpCooldown ?? prevCooldown;
  return {
    obstacles,
    arenaTick,
    warpCooldown,
    changed:
      obstacles !== prevObs ||
      arenaTick !== prevTick ||
      warpCooldown !== prevCooldown,
  };
}

export function afterReturns(
  variant: PongVariant,
  hits: number,
  curve: number,
  extras: {
    readonly obstacles?: number | undefined;
    readonly arenaTick?: number | undefined;
    readonly warpCooldown?: number | undefined;
  } = {}
): PongVariant {
  const counters = resolveCounters(variant, hits, extras);
  if (!hits && curve === variant.curve && !counters.changed) return variant;
  const rally = variant.rally + hits;
  const { arenaTick: _a, warpCooldown: _w, obstacles: _o, ...rest } = variant;
  return {
    ...rest,
    curve: curve === 0 ? 0 : curve,
    rally,
    best: Math.max(variant.best, rally),
    ...optionalCounters(
      counters.arenaTick,
      counters.warpCooldown,
      counters.obstacles
    ),
  };
}

export function curveFlight(
  ball: PongBall,
  curve: number,
  config: PongConfig,
  variant?: PongVariant
): PongBall {
  const vortex =
    variant?.arena === 'vortex'
      ? pongArenaGeometry('vortex', config).vortex
      : null;
  const vortexDelta = vortexCurveDelta(ball, vortex, config);
  if ((!curve && !vortexDelta) || !ball.vx) return ball;
  const speed = Math.hypot(ball.vx, ball.vy);
  const limit = config.maxBounceSlope;
  const multiplier = effectiveCurveMultiplier(variant);
  const absVx = Math.abs(ball.vx);
  assert.positive(absVx, 'curved ball horizontal speed must be positive');
  const curveScale = config.width * config.tickRate;
  assert.positive(curveScale, 'curve scale must be positive');
  const slope =
    ball.vy / absVx + (curve * multiplier * speed) / curveScale + vortexDelta;
  const bounded = Math.max(-limit, Math.min(limit, slope));
  const slopeNorm = Math.sqrt(1 + bounded * bounded);
  assert.positive(slopeNorm, 'curve flight slope norm must be positive');
  const horizontal = speed / slopeNorm;
  return {
    ...ball,
    vx: Math.sign(ball.vx) * horizontal,
    vy: horizontal * bounded,
  };
}
