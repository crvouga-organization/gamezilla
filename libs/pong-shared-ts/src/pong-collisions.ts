import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  PORTAL_WARP_COOLDOWN_TICKS,
  type PongArena,
  type PongArenaGeometry,
  pongArenaGeometry,
} from './pong-arena';
import {
  arenaObstacleCollisions,
  bounceFromBarrier,
  bounceFromBumper,
  type ObstacleCollision,
  warpThroughPortal,
} from './pong-arena-collisions';
import type { PongConfig } from './pong-config';
import type { PongBall, PongPaddle, PongSide } from './pong-state';

type Collision =
  | { readonly after: number; readonly kind: 'wall'; readonly side: PongSide }
  | {
      readonly after: number;
      readonly kind: 'paddle';
      readonly side: PongSide;
    }
  | { readonly after: number; readonly kind: 'point'; readonly side: PongSide }
  | ObstacleCollision;

export type PongMotion = {
  readonly curve: number;
  readonly ball: PongBall;
  readonly scorer: PongSide | null;
  readonly walls: number;
  readonly paddles: number;
  readonly obstacles: number;
  readonly warpCooldown: number;
};

type PaddleMotion = {
  readonly heights?: Record<PongSide, number>;
  readonly curve?: number | undefined;
  readonly before: Readonly<Record<PongSide, PongPaddle>>;
  readonly after: Readonly<Record<PongSide, PongPaddle>>;
  readonly arena?: PongArena | undefined;
  readonly arenaTick?: number | undefined;
  readonly warpCooldown?: number | undefined;
};

type CollisionTiming = { elapsed: number; remaining: number; seconds: number };

function wallCollisions(ball: PongBall, config: PongConfig): Collision[] {
  if (ball.vy === 0) return [];
  const wall =
    ball.vy < 0 ? config.ballRadius : config.height - config.ballRadius;
  return [{ after: (wall - ball.y) / ball.vy, kind: 'wall', side: 'left' }];
}

function paddleContact(
  ball: PongBall,
  config: PongConfig,
  motion: PaddleMotion,
  timing: { elapsed: number; after: number; seconds: number; side: PongSide }
): boolean {
  assert.positive(
    timing.seconds,
    'paddle contact step seconds must be positive'
  );
  const progress = Math.min(
    1,
    (timing.elapsed + timing.after) / timing.seconds
  );
  const paddle = motion.before[timing.side];
  const paddleY =
    paddle.y + (motion.after[timing.side].y - paddle.y) * progress;
  return (
    Math.abs(ball.y + ball.vy * timing.after - paddleY) <=
    (motion.heights?.[timing.side] ?? config.paddleHeight) / 2 +
      config.ballRadius
  );
}

function horizontalCollisions(
  ball: PongBall,
  config: PongConfig,
  motion: PaddleMotion,
  timing: CollisionTiming
): Collision[] {
  if (ball.vx === 0) return [];
  const side: PongSide = ball.vx < 0 ? 'left' : 'right';
  const sign = side === 'left' ? 1 : -1;
  const center =
    side === 'left' ? config.paddleInset : config.width - config.paddleInset;
  const face = center + sign * (config.paddleWidth / 2 + config.ballRadius);
  const after = (face - ball.x) / ball.vx;
  const collisions: Collision[] = [];
  if (
    paddleContact(ball, config, motion, {
      elapsed: timing.elapsed,
      after,
      seconds: timing.seconds,
      side,
    })
  )
    collisions.push({ after, kind: 'paddle', side });
  const goal =
    side === 'left' ? -config.ballRadius : config.width + config.ballRadius;
  collisions.push({
    after: (goal - ball.x) / ball.vx,
    kind: 'point',
    side: side === 'left' ? 'right' : 'left',
  });
  return collisions;
}

type CollisionQuery = {
  readonly ball: PongBall;
  readonly config: PongConfig;
  readonly motion: PaddleMotion;
  readonly timing: CollisionTiming;
  readonly geometry: PongArenaGeometry;
  readonly warpCooldown: number;
};

function upcomingCollision(query: CollisionQuery): Collision | null {
  const candidates = [
    ...wallCollisions(query.ball, query.config),
    ...horizontalCollisions(
      query.ball,
      query.config,
      query.motion,
      query.timing
    ),
    ...arenaObstacleCollisions(
      query.ball,
      query.config,
      query.geometry,
      query.warpCooldown
    ),
  ];
  return (
    candidates
      .filter(
        (collision) =>
          collision.after >= 0 && collision.after <= query.timing.remaining
      )
      .sort(
        (a, b) =>
          a.after - b.after ||
          Number(b.kind === 'paddle') - Number(a.kind === 'paddle')
      )[0] ?? null
  );
}

function bounceFromPaddle(
  ball: PongBall,
  collision: { readonly side: PongSide },
  config: PongConfig,
  paddleY: number
): PongBall {
  const halfPaddle = config.paddleHeight / 2;
  assert.positive(halfPaddle, 'paddle half-height must be positive');
  const offset = Math.max(-1, Math.min(1, (ball.y - paddleY) / halfPaddle));
  const slope = offset * config.maxBounceSlope;
  const speed = Math.min(
    config.maxBallSpeed,
    Math.hypot(ball.vx, ball.vy) + config.hitAcceleration
  );
  const slopeNorm = Math.sqrt(1 + slope * slope);
  assert.positive(slopeNorm, 'paddle bounce slope norm must be positive');
  const horizontal = speed / slopeNorm;
  return {
    ...ball,
    vx: collision.side === 'left' ? horizontal : -horizontal,
    vy: horizontal * slope,
  };
}

type MotionState = {
  ball: PongBall;
  curve: number;
  walls: number;
  paddles: number;
  obstacles: number;
  warpCooldown: number;
};

function applyPaddleHit(
  state: MotionState,
  side: PongSide,
  context: {
    readonly config: PongConfig;
    readonly motion: PaddleMotion;
    readonly progress: number;
    readonly seconds: number;
  }
): void {
  const { config, motion, progress, seconds } = context;
  const paddleY =
    motion.before[side].y +
    (motion.after[side].y - motion.before[side].y) * progress;
  state.ball = bounceFromPaddle(
    state.ball,
    { side },
    { ...config, paddleHeight: motion.heights?.[side] ?? config.paddleHeight },
    paddleY
  );
  state.curve = contactSpin(motion, side, seconds, config);
  state.paddles++;
}

function flipCurve(curve: number): number {
  return curve === 0 ? 0 : -curve;
}

function resolveNonPointCollision(
  state: MotionState,
  collision: Exclude<Collision, { readonly kind: 'point' }>,
  context: {
    readonly config: PongConfig;
    readonly motion: PaddleMotion;
    readonly geometry: PongArenaGeometry;
    readonly progress: number;
    readonly seconds: number;
  }
): void {
  const { config, geometry } = context;
  switch (collision.kind) {
    case 'wall':
      state.ball = {
        ...state.ball,
        y:
          state.ball.vy < 0
            ? config.ballRadius
            : config.height - config.ballRadius,
        vy: -state.ball.vy,
      };
      state.walls++;
      state.curve = flipCurve(state.curve);
      return;
    case 'bumper':
      state.ball = bounceFromBumper(state.ball, collision.bumper, config);
      state.obstacles++;
      state.curve = flipCurve(state.curve);
      return;
    case 'portal':
      state.ball = warpThroughPortal(
        state.ball,
        collision.portal,
        geometry.portals,
        config
      );
      state.obstacles++;
      state.warpCooldown = PORTAL_WARP_COOLDOWN_TICKS;
      return;
    case 'barrier':
      state.ball = bounceFromBarrier(
        state.ball,
        collision.barrier,
        collision.axis,
        config
      );
      state.obstacles++;
      if (collision.axis === 'y') state.curve = flipCurve(state.curve);
      return;
    case 'paddle':
      applyPaddleHit(state, collision.side, context);
  }
}

export function movePongBall(
  ball: PongBall,
  config: PongConfig,
  motion: PaddleMotion,
  seconds: number
): PongMotion {
  const state: MotionState = {
    ball,
    curve: motion.curve ?? 0,
    walls: 0,
    paddles: 0,
    obstacles: 0,
    warpCooldown: motion.warpCooldown ?? 0,
  };
  let remaining = seconds;
  const geometry = pongArenaGeometry(motion.arena, config, motion.arenaTick);
  for (
    let count = 0;
    count < config.maxCollisionsPerTick && seconds > 0;
    count++
  ) {
    const collision = upcomingCollision({
      ball: state.ball,
      config,
      motion,
      timing: { elapsed: seconds - remaining, remaining, seconds },
      geometry,
      warpCooldown: state.warpCooldown,
    });
    const travel = collision?.after ?? remaining;
    state.ball = {
      ...state.ball,
      x: state.ball.x + state.ball.vx * travel,
      y: state.ball.y + state.ball.vy * travel,
    };
    remaining -= travel;
    if (collision === null) break;
    if (collision.kind === 'point') return { ...state, scorer: collision.side };
    resolveNonPointCollision(state, collision, {
      config,
      motion,
      geometry,
      progress: (seconds - remaining) / seconds,
      seconds,
    });
  }
  return { ...state, scorer: null };
}

function contactSpin(
  motion: PaddleMotion,
  side: PongSide,
  seconds: number,
  config: PongConfig
): number {
  if (motion.curve === undefined) return 0;
  const displacement = motion.after[side].y - motion.before[side].y;
  const maxDisplacement = seconds * config.paddleSpeed;
  assert.positive(maxDisplacement, 'paddle max displacement must be positive');
  return Math.max(-1, Math.min(1, displacement / maxDisplacement));
}
