import { assert } from '@platform/assert-shared/singleton';
import type { PongConfig } from './pong-config';
import type { PongBall } from './pong-state';

export const PONG_ARENAS = [
  'classic',
  'bumpers',
  'portals',
  'barriers',
  'vortex',
] as const;
export type PongArena = (typeof PONG_ARENAS)[number];

export type PongBumper = {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
};

export type PongPortal = {
  readonly id: number;
  readonly pair: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly tone: 'sky' | 'accent';
};

export type PongBarrier = {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type PongVortexField = {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
};

export type PongArenaGeometry = {
  readonly bumpers: readonly PongBumper[];
  readonly portals: readonly PongPortal[];
  readonly barriers: readonly PongBarrier[];
  readonly vortex: PongVortexField | null;
};

export const PORTAL_WARP_COOLDOWN_TICKS = 18;
export const BUMPER_SPEED_KICK = 18;
export const PORTAL_SPEED_KICK = 12;
const CONTACTS_BETWEEN_RETURNS = 5;

export function arenaRests(contacts: number): boolean {
  return contacts >= CONTACTS_BETWEEN_RETURNS;
}

const EMPTY_GEOMETRY: PongArenaGeometry = Object.freeze({
  bumpers: [],
  portals: [],
  barriers: [],
  vortex: null,
});

function arenaBumpers(config: PongConfig): readonly PongBumper[] {
  const cx = config.width / 2;
  const cy = config.height / 2;
  const dx = config.width * 0.12;
  const dy = config.height * 0.225;
  const radius = Math.round(config.height * 0.0475);
  return [
    { id: 0, x: cx - dx, y: cy - dy, radius },
    { id: 1, x: cx + dx, y: cy - dy, radius },
    { id: 2, x: cx - dx, y: cy + dy, radius },
    { id: 3, x: cx + dx, y: cy + dy, radius },
  ];
}

function arenaPortals(config: PongConfig): readonly PongPortal[] {
  const cx = config.width / 2;
  const cy = config.height / 2;
  const dx = config.width * 0.125;
  const dy = config.height * 0.235;
  const radius = Math.round(config.height * 0.045);
  return [
    { id: 0, pair: 1, x: cx - dx, y: cy - dy, radius, tone: 'sky' },
    { id: 1, pair: 0, x: cx + dx, y: cy + dy, radius, tone: 'sky' },
    { id: 2, pair: 3, x: cx - dx, y: cy + dy, radius, tone: 'accent' },
    { id: 3, pair: 2, x: cx + dx, y: cy - dy, radius, tone: 'accent' },
  ];
}

function arenaBarriers(
  config: PongConfig,
  arenaTick: number
): readonly PongBarrier[] {
  const cx = config.width / 2;
  const cy = config.height / 2;
  const dx = config.width * 0.085;
  const width = config.paddleWidth;
  const height = Math.round(config.height * 0.175);
  const amplitude = config.height * 0.28;
  const offset = Math.cos(arenaTick * 0.035) * amplitude;
  return [
    { id: 0, x: cx - dx, y: cy - offset, width, height },
    { id: 1, x: cx + dx, y: cy + offset, width, height },
  ];
}

export function pongArenaGeometry(
  arena: PongArena | undefined,
  config: PongConfig,
  arenaTick = 0
): PongArenaGeometry {
  switch (arena) {
    case 'bumpers':
      return {
        bumpers: arenaBumpers(config),
        portals: [],
        barriers: [],
        vortex: null,
      };
    case 'portals':
      return {
        bumpers: [],
        portals: arenaPortals(config),
        barriers: [],
        vortex: null,
      };
    case 'barriers':
      return {
        bumpers: [],
        portals: [],
        barriers: arenaBarriers(config, arenaTick),
        vortex: null,
      };
    case 'vortex':
      return {
        bumpers: [],
        portals: [],
        barriers: [],
        vortex: {
          x: config.width / 2,
          y: config.height / 2,
          radius: Math.round(config.height * 0.3),
        },
      };
    default:
      return EMPTY_GEOMETRY;
  }
}

export function vortexCurveDelta(
  ball: PongBall,
  vortex: PongVortexField | null,
  config: PongConfig
): number {
  if (vortex === null || ball.vx === 0) return 0;
  const dx = ball.x - vortex.x;
  const dy = ball.y - vortex.y;
  const dist = Math.hypot(dx, dy);
  if (dist > vortex.radius || dist < 1e-6) return 0;
  assert.positive(vortex.radius, 'vortex radius must be positive');
  const strength = 1 - dist / vortex.radius;
  const denom = dist * Math.hypot(ball.vx, ball.vy);
  assert.positive(denom, 'vortex cross-product denominator must be positive');
  const cross = (dx * ball.vy - dy * ball.vx) / denom;
  const swirl = cross >= 0 ? 1 : -1;
  assert.positive(config.tickRate, 'pong tickRate must be positive');
  return (swirl * strength * 1.45) / config.tickRate;
}
