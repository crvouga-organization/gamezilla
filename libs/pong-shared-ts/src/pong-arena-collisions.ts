import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  BUMPER_SPEED_KICK,
  PORTAL_SPEED_KICK,
  type PongArenaGeometry,
  type PongBarrier,
  type PongBumper,
  type PongPortal,
} from './pong-arena';
import type { PongConfig } from './pong-config';
import type { PongBall } from './pong-state';

export type ObstacleCollision =
  | {
      readonly after: number;
      readonly kind: 'bumper';
      readonly bumper: PongBumper;
    }
  | {
      readonly after: number;
      readonly kind: 'portal';
      readonly portal: PongPortal;
    }
  | {
      readonly after: number;
      readonly kind: 'barrier';
      readonly barrier: PongBarrier;
      readonly axis: 'x' | 'y';
    };

const EPSILON = 1e-6;

function circleHitTime(
  ball: PongBall,
  cx: number,
  cy: number,
  combinedRadius: number
): number | null {
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const a = ball.vx * ball.vx + ball.vy * ball.vy;
  if (a < EPSILON) return null;
  const b = 2 * (dx * ball.vx + dy * ball.vy);
  const c = dx * dx + dy * dy - combinedRadius * combinedRadius;
  if (c <= 0 && b < 0) return 0;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const denom = 2 * a;
  assert.positive(
    denom,
    'circle collision quadratic denominator must be positive'
  );
  const t = (-b - Math.sqrt(disc)) / denom;
  return t >= 0 ? t : null;
}

function slabInterval(
  pos: number,
  vel: number,
  min: number,
  max: number
): { readonly enter: number; readonly exit: number } | null {
  if (Math.abs(vel) < EPSILON)
    return pos >= min && pos <= max
      ? { enter: -Infinity, exit: Infinity }
      : null;
  assert.ok(vel !== 0, 'slab velocity must be non-zero');
  const t1 = (min - pos) / vel;
  const t2 = (max - pos) / vel;
  return { enter: Math.min(t1, t2), exit: Math.max(t1, t2) };
}

function immediateBarrierAxis(
  ball: PongBall,
  barrier: PongBarrier,
  bounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minY: number;
    readonly maxY: number;
  }
): 'x' | 'y' | null {
  const overlapX = Math.min(
    Math.abs(ball.x - bounds.minX),
    Math.abs(bounds.maxX - ball.x)
  );
  const overlapY = Math.min(
    Math.abs(ball.y - bounds.minY),
    Math.abs(bounds.maxY - ball.y)
  );
  const approachingX =
    (ball.x <= barrier.x && ball.vx > 0) ||
    (ball.x >= barrier.x && ball.vx < 0);
  const approachingY =
    (ball.y <= barrier.y && ball.vy > 0) ||
    (ball.y >= barrier.y && ball.vy < 0);
  if (overlapX <= overlapY) return approachingX ? 'x' : null;
  return approachingY ? 'y' : null;
}

function barrierHit(
  ball: PongBall,
  config: PongConfig,
  barrier: PongBarrier
): ObstacleCollision | null {
  const bounds = {
    minX: barrier.x - barrier.width / 2 - config.ballRadius,
    maxX: barrier.x + barrier.width / 2 + config.ballRadius,
    minY: barrier.y - barrier.height / 2 - config.ballRadius,
    maxY: barrier.y + barrier.height / 2 + config.ballRadius,
  };
  const xSpan = slabInterval(ball.x, ball.vx, bounds.minX, bounds.maxX);
  const ySpan = slabInterval(ball.y, ball.vy, bounds.minY, bounds.maxY);
  if (xSpan === null || ySpan === null) return null;
  const tMin = Math.max(0, xSpan.enter, ySpan.enter);
  const tMax = Math.min(xSpan.exit, ySpan.exit);
  if (tMin > tMax || tMax < 0) return null;
  if (tMin === 0) {
    const axis = immediateBarrierAxis(ball, barrier, bounds);
    return axis === null ? null : { after: 0, kind: 'barrier', barrier, axis };
  }
  const axis: 'x' | 'y' = ySpan.enter > xSpan.enter ? 'y' : 'x';
  return { after: tMin, kind: 'barrier', barrier, axis };
}

export function arenaObstacleCollisions(
  ball: PongBall,
  config: PongConfig,
  geometry: PongArenaGeometry,
  warpCooldown: number
): ObstacleCollision[] {
  const hits: ObstacleCollision[] = [];
  for (const bumper of geometry.bumpers) {
    const after = circleHitTime(
      ball,
      bumper.x,
      bumper.y,
      bumper.radius + config.ballRadius
    );
    if (after !== null) hits.push({ after, kind: 'bumper', bumper });
  }
  if (warpCooldown === 0) {
    for (const portal of geometry.portals) {
      const after = circleHitTime(
        ball,
        portal.x,
        portal.y,
        portal.radius + config.ballRadius * 0.4
      );
      if (after !== null) hits.push({ after, kind: 'portal', portal });
    }
  }
  for (const barrier of geometry.barriers) {
    const hit = barrierHit(ball, config, barrier);
    if (hit !== null) hits.push(hit);
  }
  return hits;
}

function enforceHorizontalFloor(
  vx: number,
  vy: number,
  speed: number,
  fallbackSign: number
): { readonly vx: number; readonly vy: number } {
  const minVx = speed * 0.35;
  if (Math.abs(vx) >= minVx) return { vx, vy };
  const signX = vx === 0 ? fallbackSign : Math.sign(vx);
  const signY = vy === 0 ? 1 : Math.sign(vy);
  const nextVx = signX * minVx;
  const nextVy =
    signY * Math.sqrt(Math.max(0, speed * speed - nextVx * nextVx));
  return { vx: nextVx, vy: nextVy };
}

function unitDirection(
  x: number,
  y: number,
  fallbackX: number,
  fallbackY: number
): { readonly x: number; readonly y: number } {
  const len = Math.hypot(x, y);
  if (len <= EPSILON) return { x: fallbackX, y: fallbackY };
  assert.positive(len, 'direction vector length must be positive');
  return { x: x / len, y: y / len };
}

export function bounceFromBumper(
  ball: PongBall,
  bumper: PongBumper,
  config: PongConfig
): PongBall {
  const dx = ball.x - bumper.x;
  const dy = ball.y - bumper.y;
  const normal = unitDirection(dx, dy, ball.vx >= 0 ? -1 : 1, 0);
  const nx = normal.x;
  const ny = normal.y;
  const dot = ball.vx * nx + ball.vy * ny;
  const rx = ball.vx - 2 * dot * nx;
  const ry = ball.vy - 2 * dot * ny;
  const speed = Math.min(
    config.maxBallSpeed,
    Math.hypot(ball.vx, ball.vy) + BUMPER_SPEED_KICK
  );
  const reflected = unitDirection(rx, ry, nx, ny);
  const rawVx = reflected.x * speed;
  const rawVy = reflected.y * speed;
  const vel = enforceHorizontalFloor(rawVx, rawVy, speed, nx >= 0 ? 1 : -1);
  const push = bumper.radius + config.ballRadius + 0.5;
  return {
    x: Math.max(
      config.ballRadius,
      Math.min(config.width - config.ballRadius, bumper.x + nx * push)
    ),
    y: Math.max(
      config.ballRadius,
      Math.min(config.height - config.ballRadius, bumper.y + ny * push)
    ),
    vx: vel.vx,
    vy: vel.vy,
  };
}

export function warpThroughPortal(
  ball: PongBall,
  portal: PongPortal,
  portals: readonly PongPortal[],
  config: PongConfig
): PongBall {
  const dest = portals.find((candidate) => candidate.id === portal.pair);
  if (dest === undefined) return ball;
  const currentSpeed = Math.hypot(ball.vx, ball.vy);
  const nextSpeed = Math.min(
    config.maxBallSpeed,
    currentSpeed + PORTAL_SPEED_KICK
  );
  let scale = 1;
  if (currentSpeed > EPSILON) {
    assert.positive(currentSpeed, 'portal entry speed must be positive');
    scale = nextSpeed / currentSpeed;
  }
  const vx = ball.vx * scale;
  const vy = ball.vy * scale;
  let dirX = 1;
  let dirY = 0;
  if (nextSpeed > EPSILON) {
    assert.positive(nextSpeed, 'portal exit speed must be positive');
    dirX = vx / nextSpeed;
    dirY = vy / nextSpeed;
  }
  const exitOffset = dest.radius + config.ballRadius + 2;
  return {
    x: Math.max(
      config.ballRadius,
      Math.min(config.width - config.ballRadius, dest.x + dirX * exitOffset)
    ),
    y: Math.max(
      config.ballRadius,
      Math.min(config.height - config.ballRadius, dest.y + dirY * exitOffset)
    ),
    vx,
    vy,
  };
}

export function bounceFromBarrier(
  ball: PongBall,
  barrier: PongBarrier,
  axis: 'x' | 'y',
  config: PongConfig
): PongBall {
  if (axis === 'x') {
    const sign = ball.x <= barrier.x ? -1 : 1;
    const x = barrier.x + sign * (barrier.width / 2 + config.ballRadius + 0.5);
    return {
      ...ball,
      x: Math.max(
        config.ballRadius,
        Math.min(config.width - config.ballRadius, x)
      ),
      vx: -ball.vx,
    };
  }
  const sign = ball.y <= barrier.y ? -1 : 1;
  const y = barrier.y + sign * (barrier.height / 2 + config.ballRadius + 0.5);
  return {
    ...ball,
    y: Math.max(
      config.ballRadius,
      Math.min(config.height - config.ballRadius, y)
    ),
    vy: -ball.vy,
  };
}
