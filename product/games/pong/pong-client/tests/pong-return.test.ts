import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { ConfirmedSimulationFrame } from '@product/game-menu-client/game-client';
import {
  advanceReturn,
  beginReturn,
  createPongReturnCapture,
  type PongRetry,
  RETURN_STEP_MS,
} from '@product/pong-client/pong-return';
import { cpuRound } from '@product/pong-client/pong-return.example';
import { PONG_CONFIG } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import {
  initialPongState,
  PONG_NEUTRAL_INPUT,
} from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';
import { configurePong } from '@product/pong-shared/pong-variant';

function capture(frames: readonly (ConfirmedSimulationFrame | null)[]) {
  const record = createPongReturnCapture();
  let result: PongRetry | null = null;
  for (const frame of frames) result = record(frame);
  return result;
}

function decoded(frame: ConfirmedSimulationFrame | undefined) {
  const sample = present(frame, 'confirmed tick');
  return present(pongPositionCodec.decode(sample.position), 'Pong state');
}

function compareMiss(
  frames: readonly ConfirmedSimulationFrame[],
  retry: PongRetry
) {
  const { start, result } = retry;
  const terminal = present(frames.at(-1), 'completed game');
  expect(result).toBe(terminal.position);
  expect(terminal.tick - start.tick).toBeLessThanOrEqual(132);
  let attempt = beginReturn(start);
  const actual = [];
  const expected = [];
  for (const frame of frames) {
    if (frame.tick < start.tick) continue;
    if (frame.tick > start.tick)
      attempt = advanceReturn(attempt, PONG_NEUTRAL_INPUT);
    if (frame.completed) break;
    const state = decoded(frame);
    actual.push([attempt.tick, attempt.state.ball, attempt.state.variant]);
    expected.push([frame.tick, state.ball, state.variant]);
  }
  expect(actual).toEqual(expected);
  expect(attempt.tick).toBe(terminal.tick);
  expect(attempt.outcome).toBe('missed');
  expect(attempt.state.score).toEqual(start.state.score);
}

test.each([
  ['returns=classic', 0.3],
  ['training=unbeatable', 0.3],
  ['scoring=survival', 0.3],
  ['arena=portals', 0],
  ['arena=bumpers', 0.05],
  ['arena=barriers', 0.5],
  ['arena=vortex', 0.3],
] as const)(
  'retrying %s reproduces the registered CPU round tick for tick',
  (choice, random) => {
    const frames = cpuRound({ choices: [choice], random, everyTick: true });
    const stream = frames.filter(
      (frame) => frame.completed || frame.tick % 3 === 0
    );
    const retry = present(capture(stream), 'observed miss');
    compareMiss(frames, retry);
    const states = stream
      .filter((frame) => frame.tick >= retry.start.tick)
      .map(decoded);
    if (['arena=bumpers', 'arena=barriers', 'arena=portals'].includes(choice))
      expect(states.some((state) => state.variant?.obstacles)).toBeTrue();
    if (choice === 'arena=portals')
      expect(states.some((state) => state.variant?.warpCooldown)).toBeTrue();
    if (choice === 'scoring=survival')
      expect(decoded(frames.at(-1)).winner).toBeNull();
  }
);

function movingPaddle(choice: string, targetScore = 1) {
  const step = createPongStep(PONG_CONFIG);
  const start = initialPongState({ ...PONG_CONFIG, targetScore }, () => 0.9);
  let state = present(configurePong(start, choice), 'Pong option');
  const frames: ConfirmedSimulationFrame[] = [];
  for (let tick = 1; tick <= 3600; tick++) {
    const playerId = state.feedback.points === 0 ? 'right' : 'left';
    const value = {
      kind: 'target',
      target: state.ball.y / PONG_CONFIG.height,
    } as const;
    state = step(state, [{ tick, playerId, value, sequence: tick }], {
      tick,
      elapsedMs: tick * RETURN_STEP_MS,
      deltaMs: RETURN_STEP_MS,
      random: () => 0.3,
    });
    const completed = state.phase === 'completed';
    frames.push({
      side: 'white',
      tick,
      position: pongPositionCodec.encode(state),
      completed,
    });
    if (completed) return frames;
  }
  throw new Error('Pong match did not finish');
}

test('a curved shot keeps the actual spin imparted by a moving paddle', () => {
  const frames = movingPaddle('returns=spin');
  const retry = present(
    capture(frames.filter((f) => f.completed || f.tick % 3 === 0)),
    'spin shot'
  );
  expect(Math.abs(retry.start.state.variant?.curve ?? 0)).toBeGreaterThan(0);
  compareMiss(frames, retry);
});

test('a comeback remembers the player’s last miss through later opposing misses', () => {
  const frames = movingPaddle('returns=classic', 2);
  const retry = present(capture(frames), 'own miss');
  expect(decoded(frames.at(-1)).score).toEqual({ left: 2, right: 1 });
  expect(retry.start.side).toBe('left');
  expect(retry.start.state.feedback.points).toBe(0);
});

test('the next unreturned serve supersedes a previously returnable rally', () => {
  const frames = cpuRound({ choices: ['2'] });
  const first = frames.find((f) => decoded(f).feedback.points === 1);
  expect(decoded(first).stats?.rally).toBeGreaterThan(0);
  expect(decoded(frames.at(-1)).stats?.rally).toBe(0);
  expect(capture(frames)).toBeNull();
});

test('only a completed checkpoint can release a return, and new input stops at first contact', () => {
  const frames = cpuRound({ side: 'black' });
  const terminal = present(frames.pop(), 'checkpoint');
  const record = createPongReturnCapture();
  for (const frame of frames) expect(record(frame)).toBeNull();
  expect(record({ ...terminal, completed: false })).toBeNull();
  const retry = present(record(terminal), 'right paddle');
  expect(retry.start.side).toBe('right');
  const before = beginReturn(retry.start);
  const up = { kind: 'direction', direction: -1 } as const;
  let attempt = before;
  for (let i = 0; i < 150; i++) attempt = advanceReturn(attempt, up);
  expect(attempt.outcome).toBe('returned');
  expect(advanceReturn(attempt, up)).toBe(attempt);
  expect(attempt.state.feedback.paddles).toBe(
    before.state.feedback.paddles + 1
  );
  expect(attempt.state.paddles.left.y).toBe(before.state.paddles.left.y);
  expect(beginReturn(retry.start)).toEqual(before);
  expect(record(terminal)).toBeNull();
});

test('no invented retry from a result alone, another seat, powers, gaps or invalid frames', () => {
  const frames = cpuRound();
  const terminal = present(frames.pop(), 'terminal');
  expect(capture([terminal])).toBeNull();
  expect(capture([...frames, null, terminal])).toBeNull();
  expect(capture([...frames, { ...terminal, side: 'black' }])).toBeNull();
  expect(
    capture(
      [...frames, terminal].map((frame) => ({
        ...frame,
        side: 'black' as const,
      }))
    )
  ).toBeNull();
  expect(capture([...frames.slice(0, -6), terminal])).toBeNull();
  expect(capture([...frames.slice(-3), terminal])).toBeNull();
  expect(
    capture([...frames, { ...terminal, position: 'pong:{}' }, terminal])
  ).toBeNull();
  expect(capture([...frames, { ...terminal, tick: 1 }])).toBeNull();
  expect(capture(cpuRound({ choices: ['powers=standard'] }))).toBeNull();
});

test('a valid-looking but discontinuous ball cannot be offered as the same shot', () => {
  const frames = cpuRound();
  const index = frames.length - 19;
  const sample = present(frames[index], 'earlier sample');
  const state = decoded(sample);
  const position = pongPositionCodec.encode({
    ...state,
    ball: { ...state.ball, y: state.ball.y + 10 },
  });
  frames[index] = { ...sample, position };
  expect(capture(frames)).toBeNull();
});
