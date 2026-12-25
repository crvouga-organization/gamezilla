import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import * as z from 'zod';
import type { PongConfig } from './pong-config';
import type { PongBall, PongSide, PongState } from './pong-state';

export const powers = [
  'split',
  'giant',
  'shrink',
  'surge',
  'slow',
  'curve',
  'shield',
  'magnet',
  'ghost',
  'smash',
] as const;
const count = z.int().nonnegative();
const side = z.enum(['left', 'right']);
const power = z.enum(powers);
export const arcadeSchema = z
  .strictObject({
    frequency: z.enum(['standard', 'mayhem']),
    clock: count,
    index: count,
    owner: side.nullable(),
    pickup: z
      .strictObject({
        kind: power,
        x: z.number().min(0).max(1200),
        y: z.number().min(0).max(800),
        ready: count,
      })
      .nullable(),
    active: power.nullable(),
    remaining: count.max(1440),
    beneficiary: side,
    held: count.max(120),
    extra: z
      .strictObject({
        x: z.number().min(-10).max(1210),
        y: z.number().min(10).max(790),
        vx: z.number(),
        vy: z.number(),
        cooldown: count.max(60),
      })
      .nullable(),
  })
  .refine(
    (a) =>
      (a.active !== null) === a.remaining > 0 &&
      (a.active === 'split') === (a.extra !== null) &&
      (!a.held || a.active === 'magnet')
  );
export type Arcade = z.infer<typeof arcadeSchema>;
export const statsSchema = z.strictObject({
  peak: count.max(2000),
  rally: count,
  best: count,
  collected: count,
  serveWins: count,
  freeze: count.max(3),
  impact: count.max(30),
  x: z.number(),
  y: z.number(),
});
export function freshArcade(frequency: Arcade['frequency']): Arcade {
  return {
    frequency,
    clock: 0,
    index: 0,
    owner: null,
    pickup: null,
    active: null,
    remaining: 0,
    beneficiary: 'left',
    held: 0,
    extra: null,
  };
}
export function paddleSize(
  height: number,
  a: Arcade | undefined,
  side: PongSide
) {
  if (a?.active === 'giant' && a.beneficiary === side) return height * 1.5;
  if (a?.active === 'shrink' && a.beneficiary !== side) return height * 0.65;
  return height;
}
export function fitPaddles(state: PongState, c: PongConfig): PongState {
  const a = state.variant?.arcade;
  if (!a) return state;
  const fit = (s: PongSide) => {
    const p = state.paddles[s];
    const half = paddleSize(c.paddleHeight, a, s) / 2;
    return { ...p, y: Math.max(half, Math.min(c.height - half, p.y)) };
  };
  return { ...state, paddles: { left: fit('left'), right: fit('right') } };
}
function spawn(a: Arcade, b: PongBall, c: PongConfig) {
  const delay = a.frequency === 'mayhem' ? 2 : 5;
  if (a.pickup || a.clock < (a.index === 0 ? 0 : delay * c.tickRate)) return;
  const x = b.x + b.vx * 0.52;
  if (x < 140 || x > c.width - 140) return;
  const span = c.height - 2 * c.ballRadius;
  const period = 2 * span;
  assert.positive(period, 'arcade pickup vertical period must be positive');
  assert.positiveInteger(powers.length, 'arcade power list must be non-empty');
  const u = Math.abs(b.y + b.vy * 0.52 - c.ballRadius) % period;
  a.pickup = {
    kind: powers[a.index % powers.length] ?? 'split',
    x,
    y: c.ballRadius + Math.min(u, period - u),
    ready: a.clock + Math.round(c.tickRate * 0.32),
  };
  a.index++;
}
function collect(a: Arcade, b: PongBall, c: PongConfig) {
  const p = a.pickup;
  if (!p || a.clock < p.ready) return false;
  if (a.clock > p.ready + c.tickRate * 2) {
    a.pickup = null;
    a.clock = 0;
    return false;
  }
  if (Math.hypot(b.x - p.x, b.y - p.y) > 42) return false;
  if (a.active === 'split') a.extra = null;
  a.active = p.kind;
  a.remaining = c.tickRate * 6;
  a.beneficiary = a.owner ?? (b.vx > 0 ? 'left' : 'right');
  a.pickup = null;
  a.clock = 0;
  if (p.kind === 'split') {
    const speed = Math.hypot(b.vx, b.vy);
    const slope = b.vy >= 0 ? -0.6 : 0.6;
    const slopeNorm = Math.hypot(1, slope);
    assert.positive(slopeNorm, 'split ball slope norm must be positive');
    const vx = (Math.sign(b.vx) * speed) / slopeNorm;
    a.extra = { x: b.x, y: b.y, vx, vy: Math.abs(vx) * slope, cooldown: 0 };
  }
  return true;
}
function rescale(ball: PongBall, speed: number) {
  const currentSpeed = Math.hypot(ball.vx, ball.vy);
  assert.positive(currentSpeed, 'pong ball speed must be positive');
  const scale = speed / currentSpeed;
  return { ...ball, vx: ball.vx * scale, vy: ball.vy * scale };
}
function poweredBall(
  a: Arcade,
  ball: PongBall,
  c: PongConfig,
  { collected, hits }: { collected: boolean; hits: number }
) {
  if (collected && a.active === 'surge')
    ball = rescale(
      ball,
      Math.min(c.maxBallSpeed, Math.hypot(ball.vx, ball.vy) * 1.5)
    );
  if (hits && a.owner === a.beneficiary) {
    if (a.active === 'magnet') a.held = Math.round(c.tickRate / 2);
    if (a.active === 'smash') ball = rescale(ball, c.maxBallSpeed);
  }
  return ball;
}
function tickArcade(a: Arcade) {
  a.clock++;
  if (a.remaining > 0 && --a.remaining === 0) {
    if (a.active === 'split') a.extra = null;
    a.active = null;
  }
}
export function resolveArcade(
  state: PongState,
  c: PongConfig,
  hits: number,
  scorer: PongSide | null
) {
  const v = state.variant;
  if (!v?.arcade) return { state, scorer, collected: false };
  const a = { ...v.arcade };
  let ball = state.ball;
  tickArcade(a);
  if (hits) a.owner = ball.vx > 0 ? 'left' : 'right';
  spawn(a, ball, c);
  const collected = collect(a, ball, c);
  ball = poweredBall(a, ball, c, { collected, hits });
  if (scorer && a.active === 'shield' && a.beneficiary !== scorer) {
    ball = {
      ...ball,
      x: scorer === 'right' ? c.ballRadius : c.width - c.ballRadius,
      vx: -ball.vx,
    };
    a.active = null;
    a.remaining = 0;
    scorer = null;
  }
  return {
    state: fitPaddles({ ...state, ball, variant: { ...v, arcade: a } }, c),
    scorer,
    collected,
  };
}
export function aimHeld(state: PongState, c: PongConfig): PongState {
  const v = state.variant;
  if (!v?.arcade?.held) return state;
  const a = { ...v.arcade, held: v.arcade.held - 1 };
  const y = state.paddles[a.beneficiary].y;
  assert.positive(c.height, 'pong court height must be positive');
  const slope = (y / c.height - 0.5) * 2 * c.maxBounceSlope;
  const slopeNorm = Math.hypot(1, slope);
  assert.positive(slopeNorm, 'held ball slope norm must be positive');
  const vx =
    (Math.sign(state.ball.vx) * Math.hypot(state.ball.vx, state.ball.vy)) /
    slopeNorm;
  if (!a.held) {
    a.active = null;
    a.remaining = 0;
  }
  return {
    ...state,
    variant: { ...v, arcade: a },
    ball: { x: state.ball.x, y, vx, vy: Math.abs(vx) * slope },
  };
}

type ExtraFlight = { ball: PongBall; paddles: number } | null;
function flightFeedback(ball: PongBall, hit: number, second: ExtraFlight) {
  const primarySpeed = Math.hypot(ball.vx, ball.vy);
  const secondSpeed = second ? Math.hypot(second.ball.vx, second.ball.vy) : 0;
  const peak = Math.round(Math.max(primarySpeed, secondSpeed));
  const primaryHit = hit > (second?.paddles ?? 0);
  const contact =
    second?.paddles && (!primaryHit || secondSpeed > primarySpeed)
      ? second.ball
      : ball;
  return { peak, contact };
}

export function recordFlight(
  state: PongState,
  {
    hit,
    collected,
    scorer,
    second,
  }: {
    hit: number;
    collected: boolean;
    scorer: PongSide | null;
    second: ExtraFlight;
  },
  c: PongConfig
) {
  const prev = state.stats ?? {
    peak: 0,
    rally: 0,
    best: 0,
    collected: 0,
    serveWins: 0,
    impact: 0,
    x: 0,
    y: 0,
  };
  const { peak, contact } = flightFeedback(state.ball, hit, second);
  const rally = prev.rally + hit;
  const smash =
    hit > 0 && Math.hypot(contact.vx, contact.vy) >= c.maxBallSpeed * 0.85;
  return {
    ...state,
    stats: {
      peak: Math.max(prev.peak, peak),
      rally,
      best: Math.max(prev.best, rally),
      collected: prev.collected + Number(collected),
      serveWins:
        prev.serveWins +
        Number(scorer !== null && scorer !== state.servingToward),
      freeze: smash && !scorer ? 2 : 0,
      impact: hit ? 12 : Math.max(0, prev.impact - 1),
      x: hit ? contact.x : prev.x,
      y: hit ? contact.y : prev.y,
    },
  };
}
