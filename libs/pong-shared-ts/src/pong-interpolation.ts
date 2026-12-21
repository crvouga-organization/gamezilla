import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { PongConfig } from './pong-config';
import type { PongBall, PongState } from './pong-state';
import { effectivePongConfig } from './pong-variant';

type Bounds = { readonly low: number; readonly high: number };

function fold(value: number, bounds: Bounds): number {
  const span = bounds.high - bounds.low;
  if (span <= 0) return value;
  const period = 2 * span;
  assert.positive(period, 'interpolation fold period must be positive');
  const phase = (((value - bounds.low) % period) + period) % period;
  return bounds.low + (phase <= span ? phase : period - phase);
}

type Flight = {
  readonly from: number;
  readonly velocity: number;
  readonly to: number;
  readonly bounces: number;
  readonly bounds: Bounds;
};

function unfold(flight: Flight): number {
  const { to, bounces, velocity, bounds } = flight;
  if (bounces <= 0) return to;
  const span = bounds.high - bounds.low;
  if (velocity >= 0)
    return bounces % 2 === 0
      ? to + bounces * span
      : 2 * bounds.high - to + (bounces - 1) * span;
  return bounces % 2 === 0
    ? to - bounces * span
    : 2 * bounds.low - to - (bounces - 1) * span;
}

function passed(flight: Flight, at: number): number {
  if (flight.bounces <= 0) return 0;
  const span = flight.bounds.high - flight.bounds.low;
  assert.positive(span, 'interpolation flight span must be positive');
  const beyond =
    flight.velocity >= 0 ? at - flight.bounds.high : flight.bounds.low - at;
  return beyond < 0
    ? 0
    : Math.min(flight.bounces, Math.floor(beyond / span) + 1);
}

function along(flight: Flight, t: number) {
  const unfolded = flight.from + (unfold(flight) - flight.from) * t;
  return {
    at: flight.bounces === 0 ? unfolded : fold(unfolded, flight.bounds),
    passed: passed(flight, unfolded),
  };
}

const sign = (count: number) => (count % 2 === 0 ? 1 : -1);

function jumpedAcrossPortal(
  previous: PongState,
  current: PongState,
  config: PongConfig
): boolean {
  if (current.variant?.arena !== 'portals') return false;
  assert.positive(config.tickRate, 'pong tickRate must be positive');
  const maxStep =
    (effectivePongConfig(config, current.variant).maxBallSpeed /
      config.tickRate) *
    3;
  return (
    Math.hypot(
      current.ball.x - previous.ball.x,
      current.ball.y - previous.ball.y
    ) > maxStep
  );
}

function ballBetween(
  courts: { readonly previous: PongState; readonly current: PongState },
  t: number,
  surfaces: { readonly faces: Bounds; readonly edges: Bounds }
): {
  readonly ball: PongBall;
  readonly paddles: number;
  readonly walls: number;
} {
  const { previous, current } = courts;
  const paddles = current.feedback.paddles - previous.feedback.paddles;
  const walls = current.feedback.walls - previous.feedback.walls;
  const x = along(
    {
      from: previous.ball.x,
      velocity: previous.ball.vx,
      to: current.ball.x,
      bounces: paddles,
      bounds: surfaces.faces,
    },
    t
  );
  const returned = x.passed >= paddles;
  const y =
    paddles === 0
      ? along(
          {
            from: previous.ball.y,
            velocity: previous.ball.vy,
            to: current.ball.y,
            bounces: walls,
            bounds: surfaces.edges,
          },
          t
        )
      : {
          at: previous.ball.y + (current.ball.y - previous.ball.y) * t,
          passed: t < 1 ? 0 : walls,
        };
  const turned = paddles === 0 ? y.passed >= walls : returned;
  return {
    ball: {
      x: x.at,
      y: y.at,
      vx: returned ? current.ball.vx : previous.ball.vx * sign(x.passed),
      vy: turned
        ? current.ball.vy
        : previous.ball.vy * (paddles === 0 ? sign(y.passed) : 1),
    },
    paddles: x.passed,
    walls: y.passed,
  };
}

function interpolatedVariant(
  previous: PongState,
  current: PongState,
  between: { readonly paddles: number; readonly walls: number },
  t: number
): PongState['variant'] {
  const paddleDelta = current.feedback.paddles - previous.feedback.paddles;
  const wallDelta = current.feedback.walls - previous.feedback.walls;
  if (
    previous.variant &&
    (between.paddles < paddleDelta || between.walls < wallDelta)
  )
    return previous.variant;
  if (
    current.variant?.arena === 'barriers' &&
    current.variant.arenaTick !== undefined
  ) {
    const prevTick = previous.variant?.arenaTick ?? 0;
    return {
      ...current.variant,
      arenaTick: Math.max(
        1,
        Math.round(prevTick + (current.variant.arenaTick - prevTick) * t)
      ),
    };
  }
  return current.variant;
}

function phaseChanged(previous: PongState, current: PongState): boolean {
  return (
    previous.phase !== current.phase ||
    previous.feedback.points !== current.feedback.points ||
    previous.feedback.serves !== current.feedback.serves
  );
}

export function createPongInterpolation(config: PongConfig) {
  const face = config.paddleInset + config.paddleWidth / 2 + config.ballRadius;
  const surfaces = {
    faces: { low: face, high: config.width - face },
    edges: { low: config.ballRadius, high: config.height - config.ballRadius },
  };
  return (
    previous: PongState,
    current: PongState,
    fraction: number
  ): PongState => {
    const t = Math.max(0, Math.min(1, fraction));
    const paddles = {
      left: {
        ...current.paddles.left,
        y:
          previous.paddles.left.y +
          (current.paddles.left.y - previous.paddles.left.y) * t,
      },
      right: {
        ...current.paddles.right,
        y:
          previous.paddles.right.y +
          (current.paddles.right.y - previous.paddles.right.y) * t,
      },
    };
    if (previous.variant?.arcade?.active !== current.variant?.arcade?.active)
      return t < 0.5 ? previous : current;
    if (phaseChanged(previous, current))
      return t < 1
        ? {
            ...previous,
            paddles: {
              left: { ...previous.paddles.left, y: paddles.left.y },
              right: { ...previous.paddles.right, y: paddles.right.y },
            },
          }
        : current;
    if (
      current.variant?.arcade?.extra ||
      previous.variant?.arcade?.extra ||
      jumpedAcrossPortal(previous, current, config)
    )
      return t < 0.5 ? { ...previous, paddles } : { ...current, paddles };
    const between = ballBetween({ previous, current }, t, surfaces);
    const variant = interpolatedVariant(previous, current, between, t);
    return {
      ...current,
      ball: between.ball,
      ...(variant && { variant }),
      feedback: {
        ...current.feedback,
        paddles: previous.feedback.paddles + between.paddles,
        walls: previous.feedback.walls + between.walls,
      },
      paddles,
    };
  };
}
