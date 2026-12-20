import { expect, test } from 'bun:test';
import { pongCodec } from '@libs/pong-shared-ts/pong-codec';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import {
  initialPongState,
  type PongSide,
  type PongState,
} from '@libs/pong-shared-ts/pong-state';
import { createPongStep } from '@libs/pong-shared-ts/pong-step';
import { configurePong } from '@libs/pong-shared-ts/pong-variant';
import { present } from '@pkgs/assert-root-shared-ts/present';

function frame(rate: number, tick: number, vertical = 1) {
  let draw = 0;
  return {
    tick,
    deltaMs: 1000 / rate,
    elapsedMs: (tick * 1000) / rate,
    random: () => (++draw === 1 && vertical < 0 ? 0 : 0.75),
  };
}

const sides = ['left', 'right'] as const;
const shots = [
  { offset: 0, slope: 0, walls: 0 },
  { offset: 30, slope: 0.5, walls: 1 },
  { offset: 80, slope: 1.2, walls: 2 },
];

const first = Math.hypot(517, 258.5) / 480;
const second = first + 1034 / 516;
const third = second + 1034 / 552;
const fourth = third + 1034 / 588;

function defend(tick: number, playerId: PongSide, y: number) {
  return {
    tick,
    sequence: tick,
    playerId,
    value: { kind: 'target' as const, target: y / 800 },
  };
}

function checkFourthShot(
  state: PongState,
  elapsed: number,
  orientation: { horizontal: number; vertical: number },
  slope: number
) {
  const { horizontal, vertical } = orientation;
  const angle = Math.atan(slope);
  const vx = 624 * Math.cos(angle);
  const vy = 624 * Math.sin(angle);
  const unfolded = 648.5 + vy * elapsed;
  const walls = Math.floor(unfolded / 780);
  const folded = 780 - Math.abs((unfolded % 1560) - 780);
  expect(state.feedback).toEqual({ walls, paddles: 4, serves: 1, points: 0 });
  expect(state.ball.x).toBeCloseTo(600 + horizontal * (vx * elapsed - 517), 5);
  expect(state.ball.y).toBeCloseTo(400 + vertical * (folded - 390), 5);
  expect(state.ball.vx).toBeCloseTo(horizontal * vx, 5);
  expect(state.ball.vy).toBeCloseTo(vertical * (walls % 2 === 0 ? vy : -vy), 5);
}

function startRally(rate: number, receiver: PongSide, vertical: number) {
  const config = pongConfig({ tickRate: rate, targetScore: 3 });
  const codec = pongCodec(config);
  const step = createPongStep(config);
  const horizontal = receiver === 'left' ? -1 : 1;
  const scorer: PongSide = receiver === 'left' ? 'right' : 'left';
  const initial = initialPongState(config, () => (horizontal < 0 ? 0 : 0.75));
  let state = present(configurePong(initial, 'scoring=rally'), 'rally');
  const y = 400 + vertical * 258.5;
  for (let tick = 0; tick < rate * 3; tick++) {
    const inputs = sides.map((side) => defend(tick + 1, side, y));
    state = step(state, inputs, frame(rate, tick + 1, vertical));
  }
  expect(state.servingToward).toBe(receiver);
  return { initial, state, step, codec, horizontal, scorer, y, tick: 3 * rate };
}

function fourReturns(
  rate: number,
  receiver: PongSide,
  vertical: number,
  shot: (typeof shots)[number]
) {
  const start = startRally(rate, receiver, vertical);
  const { initial, step, codec, horizontal, scorer, y } = start;
  let { state, tick } = start;
  const contact = [first, second, third, fourth].map((s) =>
    Math.ceil(s * rate)
  );
  const end = fourth + Math.hypot(1127, 1127 * shot.slope) / 624;
  const goal = Math.ceil(end * rate);
  let replay: PongState | undefined;
  for (let i = 1; i <= goal; i++) {
    const inputs =
      i > Math.ceil(third * rate) && i <= fourth * rate
        ? [
            defend(tick + 1, scorer, y - vertical * shot.offset),
            defend(tick + 1, receiver, shot.slope === 0 ? 400 : y),
          ]
        : [];
    state = step(state, inputs, frame(rate, ++tick));
    if (replay) {
      replay = step(replay, inputs, frame(rate, tick));
      if (contact.includes(i)) expect(replay).toEqual(state);
    }
    if (i === Math.ceil(third * rate) - 1)
      replay = present(codec.decode(codec.encode(state)), 'before return');
    if (i === goal) break;
    const hits = contact.filter((at) => at <= i).length;
    expect(state.phase).toBe('playing');
    expect(state.feedback.paddles).toBe(hits);
    if (hits === 4)
      checkFourthShot(
        state,
        i / rate - fourth,
        { horizontal, vertical },
        shot.slope
      );
  }
  expect(replay).toEqual(state);
  expectRallyScore(state, shot.walls, receiver, scorer);
  expect(state.ball).toEqual(initial.ball);
  expect(codec.decode(codec.encode(state))).toEqual(state);
  expect(step(state, [], frame(rate, tick + 1))).toBe(state);
}

function expectRallyScore(
  state: PongState,
  walls: number,
  receiver: PongSide,
  scorer: PongSide
) {
  expect(state.stats).toMatchObject({
    rally: 4,
    best: 4,
    serveWins: 1,
    peak: 624,
  });
  expect(state.feedback).toEqual({
    walls,
    paddles: 4,
    points: 1,
    serves: 1,
  });
  expect(state.score[scorer]).toBe(3);
  expect(state.score[receiver]).toBe(0);
  expect(state.winner).toBe(scorer);
  expect(state.phase).toBe('completed');
  expect(state.servingToward).toBe(receiver);
}

test.each([30, 59, 60, 120, 144, 240])(
  'four returns earn three points on the geometric goal tick and replay at %i Hz',
  (rate) => {
    for (const receiver of sides)
      for (const vertical of [-1, 1])
        for (const shot of shots) fourReturns(rate, receiver, vertical, shot);
  }
);

function defendEdge(
  rate: number,
  side: PongSide,
  vertical: 1 | -1,
  hit: boolean
) {
  const config = pongConfig({ tickRate: rate, targetScore: 1 });
  const initial = initialPongState(config, () => (side === 'left' ? 0 : 0.75));
  const step = createPongStep(config);
  const horizontal = side === 'left' ? -1 : 1;
  const face = 600 + horizontal * 517;
  const halfwayPaddleTravel = 300 / rate;
  const margin = 75 / rate;
  const y =
    400 + vertical * (82 + halfwayPaddleTravel + (hit ? -margin : margin));
  const start: PongState = {
    ...initial,
    phase: 'playing',
    countdown: 0,
    feedback: { ...initial.feedback, serves: 1 },
    ball: {
      x: face - (horizontal * 540) / rate,
      y,
      vx: horizontal * 1080,
      vy: 0,
    },
  };
  const defend = {
    playerId: side,
    tick: 1,
    sequence: 1,
    value: { kind: 'direction' as const, direction: vertical },
  };
  const result = step(start, [defend], frame(rate, 1));
  expect(result.paddles[side].y).toBeCloseTo(400 + (vertical * 600) / rate, 9);
  expect(result.feedback.paddles).toBe(Number(hit));
  expect(result.score).toEqual({ left: 0, right: 0 });
  if (hit) {
    const angle = Math.atan(1.2);
    expect(result.ball.x).toBeCloseTo(
      face - (horizontal * 540 * Math.cos(angle)) / rate,
      9
    );
    expect(result.ball.y).toBeCloseTo(
      y + (vertical * 540 * Math.sin(angle)) / rate,
      9
    );
    expect(Math.hypot(result.ball.vx, result.ball.vy)).toBeCloseTo(1080, 9);
  } else {
    expect(result.ball.x).toBeCloseTo(face + (horizontal * 540) / rate, 9);
    expect(result.ball.vx).toBe(horizontal * 1080);
  }
  if (hit) expectSmashPause(step, result, rate);
  else expectMissedGoal(step, result, rate, side);
}

function expectSmashPause(
  step: ReturnType<typeof createPongStep>,
  result: PongState,
  rate: number
) {
  let held = result;
  expect(held.stats?.freeze).toBe(2);
  for (const tick of [2, 3]) {
    held = step(held, [], frame(rate, tick));
    expect(held.ball).toEqual(result.ball);
    expect(held.stats?.freeze).toBe(3 - tick);
  }
  const next = step(held, [], frame(rate, 4));
  expect(next.feedback).toEqual(result.feedback);
  expect(next.ball.x).toBeCloseTo(result.ball.x + result.ball.vx / rate, 9);
}

function expectMissedGoal(
  step: ReturnType<typeof createPongStep>,
  result: PongState,
  rate: number,
  receiver: PongSide
) {
  const scorer = receiver === 'left' ? 'right' : 'left';
  const goal = Math.ceil(0.5 + ((610 - 517) * rate) / 1080);
  let state = result;
  expect(state.stats?.freeze).toBe(0);
  for (let tick = 2; tick < goal; tick++) {
    state = step(state, [], frame(rate, tick));
    expect(state.phase).toBe('playing');
    expect(state.feedback).toEqual(result.feedback);
    expect(state.ball.x).toBeCloseTo(
      result.ball.x + ((tick - 1) * result.ball.vx) / rate,
      9
    );
  }
  state = step(state, [], frame(rate, goal));
  expect(state.phase).toBe('completed');
  expect(state.feedback).toEqual({ ...result.feedback, points: 1 });
  expect(state.score[receiver]).toBe(0);
  expect(state.score[scorer]).toBe(1);
  expect(state.winner).toBe(scorer);
}

test.each(sides)(
  'a moving %s paddle cannot save a shot after it passes, at every legal tick rate',
  (side) => {
    for (let rate = 30; rate <= 240; rate++)
      for (const vertical of [-1, 1] as const) {
        defendEdge(rate, side, vertical, true);
        defendEdge(rate, side, vertical, false);
      }
  }
);
