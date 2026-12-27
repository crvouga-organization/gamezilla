import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { pongConfig } from '@product/pong-shared/pong-config';
import {
  initialPongState,
  type PongSide,
  type PongState,
} from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';

const config = pongConfig({ targetScore: 1 });
const step = createPongStep(config);

function frame(tick: number, vertical = 1) {
  let draw = 0;
  return {
    tick,
    deltaMs: 1000 / 60,
    elapsedMs: (1000 * tick) / 60,
    random: () => (++draw === 1 && vertical < 0 ? 0 : 0.75),
  };
}

test('a ball outside the left paddle’s reach keeps its course past the paddle', () => {
  let state: PongState = {
    ...initialPongState(config, () => 0),
    countdown: 0,
    phase: 'playing',
    feedback: { serves: 1, points: 0, paddles: 0, walls: 0 },
    ball: { x: 100, y: 500, vx: -480, vy: 120 },
  };
  for (let tick = 1; tick <= 13; tick++) {
    state = step(state, [], frame(tick));
    expect(state.ball).toEqual({
      x: 100 - 8 * tick,
      y: 500 + 2 * tick,
      vx: -480,
      vy: 120,
    });
    expect(state.feedback.paddles).toBe(0);
  }
  expect(step(state, [], frame(14)).winner).toBe('right');
});

test.each([
  [881, 917, 0],
  [882, 918, 2],
  [883, 919, 2],
  [1080, 1080, 2],
] as const)(
  'a centre hit at speed %i returns at %i and holds for %i ticks',
  (incoming, outgoing, pause) => {
    const start: PongState = {
      ...initialPongState(config, () => 0),
      countdown: 0,
      phase: 'playing',
      feedback: { serves: 1, points: 0, paddles: 0, walls: 0 },
      ball: { x: 90, y: 400, vx: -incoming, vy: 0 },
    };
    const hit = step(start, [], frame(1));
    expect(hit.feedback.paddles).toBe(1);
    expect(hit.ball.vx).toBe(outgoing);
    expect(hit.ball.vy).toBe(0);
    expect(hit.stats?.freeze).toBe(pause);
    let state = hit;
    for (let elapsed = 1; elapsed <= pause; elapsed++) {
      state = step(state, [], frame(1 + elapsed));
      expect(state.ball).toEqual(hit.ball);
      expect(state.stats?.freeze).toBe(pause - elapsed);
    }
    const next = step(state, [], frame(2 + pause));
    expect(next.ball.x).toBeCloseTo(hit.ball.x + outgoing / 60, 8);
    expect(next.ball.y).toBe(400);
  }
);

function rally(receiver: PongSide, vertical: number) {
  const other = receiver === 'left' ? 'right' : 'left';
  let state = initialPongState(config, () => (receiver === 'left' ? 0 : 0.75));
  const history = [];
  const contactOffset = 517 * 0.5;
  const returnFromEdge = 400 + vertical * (contactOffset - 80);
  for (let tick = 1; tick <= 500 && state.phase !== 'completed'; tick++) {
    const steer = (playerId: PongSide, y: number) => ({
      playerId,
      tick,
      sequence: tick,
      value: { kind: 'target' as const, target: y / 800 },
    });
    state = step(
      state,
      [steer(receiver, returnFromEdge), steer(other, 400 - vertical * 240)],
      frame(tick, vertical)
    );
    history.push(state);
  }
  expect(state.phase).toBe('completed');
  expect(state.feedback).toEqual({
    serves: 1,
    paddles: 1,
    walls: 2,
    points: 1,
  });
  expect(state.winner).toBe(receiver);
  expect(state.score[receiver]).toBe(1);
  expect(state.score[other]).toBe(0);
  return history;
}

test('a classic rally reflects at every tick through serve, return, walls, miss and result', () => {
  const original = rally('right', 1);
  for (const [receiver, vertical] of [
    ['left', 1],
    ['right', -1],
    ['left', -1],
  ] as const) {
    const mirror = rally(receiver, vertical);
    expect(mirror).toHaveLength(original.length);
    const horizontal = receiver === 'right' ? 1 : -1;
    const other = receiver === 'right' ? 'left' : 'right';
    for (const [index, state] of original.entries()) {
      const reflected = present(mirror[index], 'corresponding tick');
      expect(reflected.phase).toBe(state.phase);
      expect(reflected.feedback).toEqual(state.feedback);
      expect(reflected.paddles[receiver].y).toBeCloseTo(
        400 + vertical * (state.paddles.right.y - 400),
        8
      );
      expect(reflected.paddles[other].y).toBeCloseTo(
        400 + vertical * (state.paddles.left.y - 400),
        8
      );
      expect(reflected.ball.x).toBeCloseTo(
        600 + horizontal * (state.ball.x - 600),
        8
      );
      expect(reflected.ball.y).toBeCloseTo(
        400 + vertical * (state.ball.y - 400),
        8
      );
      expect(reflected.ball.vx).toBeCloseTo(horizontal * state.ball.vx, 8);
      expect(reflected.ball.vy).toBeCloseTo(vertical * state.ball.vy, 8);
    }
  }
});
