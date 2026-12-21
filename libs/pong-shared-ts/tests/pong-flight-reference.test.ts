import { expect, test } from 'bun:test';
import { pongCodec } from '@libs/pong-shared-ts/pong-codec';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import {
  initialPongState,
  type PongState,
} from '@libs/pong-shared-ts/pong-state';
import { createPongStep } from '@libs/pong-shared-ts/pong-step';
import { configurePong } from '@libs/pong-shared-ts/pong-variant';
import { present } from '@pkgs/assert-root-shared-ts/present';

function frame(rate: number, tick: number, sample = 0.5) {
  return {
    tick,
    deltaMs: 1000 / rate,
    elapsedMs: (tick * 1000) / rate,
    random: () => sample,
  };
}

const rates = [30, 60, 120, 240];
const directions = [-1, 1];

function corner(
  rate: number,
  dx: number,
  dy: number,
  plane: number
): PongState {
  const initial = initialPongState(
    pongConfig({ tickRate: rate, targetScore: 1 }),
    () => 0
  );
  const y = dy < 0 ? 72 : 728;
  return {
    ...initial,
    phase: 'playing',
    countdown: 0,
    feedback: { ...initial.feedback, serves: 1 },
    paddles: {
      left: { ...initial.paddles.left, y },
      right: { ...initial.paddles.right, y },
    },
    ball: {
      x: (dx < 0 ? plane : 1200 - plane) - (dx * 480) / rate,
      y: (dy < 0 ? 10 : 790) - (dy * 360) / rate,
      vx: dx * 480,
      vy: dy * 360,
    },
  };
}

test.each(rates)(
  'a goal coincident with a wall at the end of a %i Hz tick finishes immediately',
  (rate) => {
    const config = pongConfig({ tickRate: rate, targetScore: 1 });
    const step = createPongStep(config);
    const codec = pongCodec(config);
    for (const dx of directions)
      for (const dy of directions) {
        const start = corner(rate, dx, dy, -10);
        const restored = present(codec.decode(codec.encode(start)), 'corner');
        const end = step(restored, [], frame(rate, 1));
        expect(end.phase).toBe('completed');
        expect(end.winner).toBe(dx < 0 ? 'right' : 'left');
        expect(end.feedback).toEqual({
          walls: 1,
          paddles: 0,
          points: 1,
          serves: 1,
        });
        expect(step(end, [], frame(rate, 2))).toBe(end);
        expect(codec.decode(codec.encode(end))).toEqual(end);
      }
  }
);

test.each(rates)(
  'a simultaneous wall and paddle contact resolves both normals exactly once at %i Hz',
  (rate) => {
    const config = pongConfig({ tickRate: rate, targetScore: 1 });
    const step = createPongStep(config);
    const codec = pongCodec(config);
    for (const dx of directions)
      for (const dy of directions) {
        const start = corner(rate, dx, dy, 83);
        const hit = step(start, [], frame(rate, 1));
        expect(hit.feedback).toEqual({
          walls: 1,
          paddles: 1,
          points: 0,
          serves: 1,
        });
        expect(hit.ball.vx * dx).toBeLessThan(0);
        expect(hit.ball.vy * dy).toBeLessThan(0);
        expect(Math.hypot(hit.ball.vx, hit.ball.vy)).toBeCloseTo(636, 9);
        const restored = present(codec.decode(codec.encode(hit)), 'contact');
        const next = step(restored, [], frame(rate, 2));
        expect(next.feedback).toEqual(hit.feedback);
        expect(next.ball.x).toBeCloseTo(hit.ball.x + hit.ball.vx / rate, 9);
        expect(next.ball.y).toBeCloseTo(hit.ball.y + hit.ball.vy / rate, 9);
      }
  }
);

test('a nonfinite tick cannot corrupt the paddle coordinates', () => {
  const config = pongConfig();
  const initial = initialPongState(config, () => 0);
  expect(() =>
    createPongStep(config)(initial, [], {
      ...frame(60, 1),
      deltaMs: Number.NaN,
    })
  ).toThrow('fixed timestep');
});

function runUnreturnedServes(rate: number, dx: number, mode: string) {
  const config = pongConfig({ tickRate: rate, targetScore: 3 });
  const codec = pongCodec(config);
  const step = createPongStep(config);
  const initial = initialPongState(config, () => (dx < 0 ? 0 : 0.75));
  let state = present(configurePong(initial, 'scoring=' + mode), 'scoring');
  let tick = 0;
  for (const [index, sample] of [0, 0.5, 0.96875].entries()) {
    for (let wait = index === 0 ? 3 * rate : rate; wait > 0; wait--) {
      expect(state.phase).toBe('countdown');
      expect(state.countdown).toBe(wait);
      state = step(state, [], frame(rate, ++tick, sample));
    }
    const slope = (sample < 0.5 ? -1 : 1) * (0.2 + 0.4 * sample);
    const distance = Math.hypot(610, 610 * slope);
    const goalTick = Math.ceil((rate * distance) / 480);
    const checkpoint = Math.floor(goalTick / 2);
    for (let elapsed = 0; elapsed < checkpoint; elapsed++)
      state = step(state, [], frame(rate, ++tick));
    const traveled = (480 * checkpoint) / rate;
    expect(state.ball.x).toBeCloseTo(600 + (dx * 610 * traveled) / distance, 8);
    expect(state.ball.y).toBeCloseTo(
      400 + (slope * 610 * traveled) / distance,
      8
    );
    let replay = present(codec.decode(codec.encode(state)), 'midflight');
    for (let elapsed = checkpoint; elapsed < goalTick; elapsed++) {
      expect(state.phase).toBe('playing');
      state = step(state, [], frame(rate, ++tick));
      replay = step(replay, [], frame(rate, tick));
    }
    const points = index + 1;
    expect(replay).toEqual(state);
    expect(state.score).toEqual(
      dx < 0 ? { left: 0, right: points } : { left: points, right: 0 }
    );
    expect(state.feedback).toEqual({
      walls: 0,
      paddles: 0,
      points,
      serves: points,
    });
    expect(state.ball).toEqual(initial.ball);
    expect(state.servingToward).toBe(initial.servingToward);
    expect(codec.decode(codec.encode(state))).toEqual(state);
  }
  expect(state.phase).toBe('completed');
  expect(state.winner).toBe(
    mode === 'survival' ? null : dx < 0 ? 'right' : 'left'
  );
  expect(step(state, [], frame(rate, tick + 1))).toBe(state);
}

test.each(['classic', 'deuce', 'rally', 'survival'])(
  '%s matches follow the straight-line serve distance through every score and replay',
  (mode) => {
    for (const rate of rates)
      for (const dx of directions) runUnreturnedServes(rate, dx, mode);
  }
);
