import { expect, test } from 'bun:test';
import {
  type Arcade,
  paddleSize,
  powers,
} from '@libs/pong-shared-ts/pong-arcade';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import { pongPositionCodec as codec } from '@libs/pong-shared-ts/pong-game';
import {
  initialPongState,
  type PongState,
} from '@libs/pong-shared-ts/pong-state';
import { createPongStep } from '@libs/pong-shared-ts/pong-step';
import { configurePong } from '@libs/pong-shared-ts/pong-variant';
import { present } from '@pkgs/assert-root-shared-ts/present';

const config = pongConfig();
const step = createPongStep(config);
const ctx = { tick: 1, deltaMs: 1000 / 60, elapsedMs: 0, random: () => 0.5 };
const opening = present(
  configurePong(
    initialPongState(config, () => 0.9),
    'powers=standard'
  ),
  'standard'
);
const variant = present(opening.variant, 'variant');
const arcade = present(variant.arcade, 'arcade');
function play(patch: Partial<Arcade>): PongState {
  return {
    ...opening,
    phase: 'playing',
    countdown: 0,
    ball: { x: 600, y: 400, vx: 480, vy: 0 },
    variant: { ...variant, arcade: { ...arcade, ...patch } },
  };
}
for (const kind of powers) {
  test(`collect, serialize and expire ${kind}`, () => {
    const state = play({
      pickup: { kind, x: 608, y: 400, ready: 1 },
      index: 1,
    });
    const got = step(state, [], ctx);
    expect(got.variant?.arcade?.active).toBe(kind);
    expect(got.stats?.collected).toBe(1);
    expect(codec.decode(codec.encode(got))).toEqual(got);
    const a = present(got.variant?.arcade, 'pickup');
    const expired = step(play({ ...a, remaining: 1 }), [], ctx);
    expect(expired.variant?.arcade?.active).toBeNull();
    expect(expired.variant?.arcade?.extra).toBeNull();
    expect(codec.decode(codec.encode(expired))).toEqual(expired);
    expect(state.variant?.arcade?.active).toBeNull();
  });
}

test('paddle buffs affect the correct face and clamp to the court', () => {
  const giant = play({ active: 'giant', remaining: 30 });
  const small = play({ active: 'shrink', remaining: 30 });
  expect(paddleSize(144, giant.variant?.arcade, 'left')).toBe(216);
  expect(paddleSize(144, small.variant?.arcade, 'right')).toBeLessThan(144);
  const ball = { x: 85, y: 505, vx: -480, vy: 0 };
  expect(step({ ...giant, ball }, [], ctx).feedback.paddles).toBe(1);
  expect(step({ ...small, ball }, [], ctx).feedback.paddles).toBe(0);
});

test('slow motion reduces travel and a smash pauses two frames without losing speed', () => {
  const slow = step(play({ active: 'slow', remaining: 90 }), [], ctx);
  expect(slow.ball.x).toBeCloseTo(604.4);
  const smash = step(
    {
      ...play({ active: 'smash', remaining: 90 }),
      ball: { x: 85, y: 400, vx: -480, vy: 0 },
    },
    [],
    ctx
  );
  expect(smash.ball.vx).toBe(config.maxBallSpeed);
  expect(smash.stats?.peak).toBe(config.maxBallSpeed);
  const first = step(smash, [], ctx);
  const second = step(first, [], ctx);
  expect(second.ball).toEqual(smash.ball);
  expect(step(second, [], ctx).ball.x).toBeGreaterThan(smash.ball.x);
});

test('codec rejects inconsistent pickups, impossible timers and invalid telemetry', () => {
  for (const patch of [
    { active: 'split', remaining: 20 },
    { held: 1 },
    { remaining: -1 },
    { active: 'ghost', remaining: 1500 },
  ] as const) {
    expect(codec.decode(`pong:${JSON.stringify(play(patch))}`)).toBeNull();
  }
  expect(
    codec.decode(`pong:${JSON.stringify({ ...play({}), stats: { peak: -1 } })}`)
  ).toBeNull();
});

test('a split return reports its own impact position and peak even as the split expires', () => {
  const start = play({
    active: 'split',
    remaining: 1,
    extra: { x: 85, y: 400, vx: -config.maxBallSpeed, vy: 0, cooldown: 0 },
  });
  const next = step(start, [], ctx);
  expect(next.stats?.rally).toBe(1);
  expect(next.stats?.peak).toBe(config.maxBallSpeed);
  expect(next.stats?.x).toBeLessThan(110);
  expect(next.stats?.freeze).toBe(2);
  expect(next.variant?.arcade?.extra).toBeNull();
  expect(codec.decode(codec.encode(next))).toEqual(next);
});
