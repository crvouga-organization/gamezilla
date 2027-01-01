import { assert } from '@platform/assert-shared/singleton';
import type { ConfirmedSimulationFrame } from '@product/game-menu-client/game-client';
import { PONG_CONFIG } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import {
  otherPongSide,
  PONG_NEUTRAL_INPUT,
  type PongInput,
  type PongSide,
  type PongState,
} from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';
import { pointValue } from '@product/pong-shared/pong-variant';

const step = createPongStep(PONG_CONFIG);
export const RETURN_STEP_MS = 1000 / PONG_CONFIG.tickRate;
const WINDOW_TICKS = 2 * PONG_CONFIG.tickRate;
const MAX_GAP = 4 * (PONG_CONFIG.tickRate / PONG_CONFIG.snapshotRate);
const MIN_LEAD = PONG_CONFIG.tickRate / 3;
const MAX_POSITION_LENGTH = 4096;

type Snapshot = {
  readonly state: PongState;
  readonly tick: number;
  readonly side: PongSide;
};

export type PongRetry = {
  readonly start: Snapshot;
  readonly result: string;
};

export type ReturnAttempt = Snapshot & {
  readonly outcome: 'playing' | 'returned' | 'missed';
  readonly elapsed: number;
};

function clearedPaddle(y: number) {
  return { y, input: PONG_NEUTRAL_INPUT, inputTick: 0 };
}

export function beginReturn(start: Snapshot): ReturnAttempt {
  return { ...start, elapsed: 0, outcome: 'playing' };
}

function noServe(): never {
  throw new Error('A private return ends before the next serve');
}

function returnOutcome(before: ReturnAttempt, next: PongState) {
  if (next.feedback.paddles !== before.state.feedback.paddles) {
    const hit = next.ball.x < PONG_CONFIG.width / 2 ? 'left' : 'right';
    return before.side === hit ? 'returned' : 'missed';
  }
  if (next.phase !== 'playing' || before.elapsed + 1 >= WINDOW_TICKS + MAX_GAP)
    return 'missed';
  return 'playing';
}

export function advanceReturn(
  before: ReturnAttempt,
  input: PongInput
): ReturnAttempt {
  if (before.outcome !== 'playing') return before;
  const tick = before.tick + 1;
  const next = step(
    before.state,
    [{ playerId: before.side, tick, sequence: tick, value: input }],
    {
      tick,
      deltaMs: RETURN_STEP_MS,
      elapsedMs: tick * RETURN_STEP_MS,
      random: noServe,
    }
  );
  return {
    side: before.side,
    tick,
    elapsed: before.elapsed + 1,
    state: next.phase === 'playing' ? next : before.state,
    outcome: returnOutcome(before, next),
  };
}

function snapshot(frame: ConfirmedSimulationFrame): Snapshot | null {
  if (frame.side !== 'white' && frame.side !== 'black') return null;
  if (
    !Number.isSafeInteger(frame.tick) ||
    frame.tick < 0 ||
    frame.position.length > MAX_POSITION_LENGTH
  )
    return null;
  const state = pongPositionCodec.decode(frame.position);
  if (!state || state.variant?.arcade) return null;
  return {
    state: {
      ...state,
      paddles: {
        left: clearedPaddle(state.paddles.left.y),
        right: clearedPaddle(state.paddles.right.y),
      },
    },
    tick: frame.tick,
    side: frame.side === 'white' ? 'left' : 'right',
  };
}

function sameGame(before: Snapshot, after: Snapshot) {
  return (
    before.side === after.side &&
    before.tick < after.tick &&
    after.tick - before.tick <= MAX_GAP &&
    before.state.targetScore === after.state.targetScore &&
    before.state.feedback.serves <= after.state.feedback.serves &&
    before.state.feedback.paddles <= after.state.feedback.paddles
  );
}

function sameFlight(before: PongState, after: PongState) {
  return (
    before.feedback.serves === after.feedback.serves &&
    before.feedback.paddles === after.feedback.paddles
  );
}

function confirmedPoint(before: PongState, after: PongState) {
  const missed = after.servingToward;
  const scored = otherPongSide(missed);
  return (
    before.phase === 'playing' &&
    after.phase !== 'playing' &&
    after.feedback.points === before.feedback.points + 1 &&
    sameFlight(before, after) &&
    after.score[missed] === before.score[missed] &&
    after.score[scored] === before.score[scored] + pointValue(before)
  );
}

function sameBall(before: PongState, after: PongState) {
  return (
    before.ball.x === after.ball.x &&
    before.ball.y === after.ball.y &&
    before.ball.vx === after.ball.vx &&
    before.ball.vy === after.ball.vy
  );
}

function closestSample(flight: readonly Snapshot[], first: Snapshot) {
  const { paddleInset, paddleWidth, ballRadius, width } = PONG_CONFIG;
  const edge = paddleInset + paddleWidth / 2 + ballRadius;
  const face = first.side === 'left' ? edge : width - edge;
  return flight.reduce(
    (near, sample) =>
      Math.abs(sample.state.ball.x - face) < Math.abs(near.state.ball.x - face)
        ? sample
        : near,
    first
  );
}

function playableStart(flight: readonly Snapshot[], end: Snapshot) {
  const start = flight[0];
  if (!start?.state.stats?.rally) return null;
  const nearest = closestSample(flight, start);
  assert.positive(PONG_CONFIG.height, 'Pong court height must be positive');
  const input = {
    kind: 'target',
    target: nearest.state.ball.y / PONG_CONFIG.height,
  } as const;
  let attempt = beginReturn(start);
  let index = 1;
  for (let i = 0; i < WINDOW_TICKS + MAX_GAP; i++) {
    if (attempt.tick >= end.tick || attempt.outcome !== 'playing') break;
    attempt = advanceReturn(attempt, input);
    const sample = flight[index];
    if (sample?.tick === attempt.tick && attempt.outcome === 'playing') {
      if (!sameBall(attempt.state, sample.state)) return null;
      index++;
    }
  }
  return attempt.outcome === 'returned' && attempt.elapsed >= MIN_LEAD
    ? start
    : null;
}

function record(flight: Snapshot[], current: Snapshot) {
  if (current.state.phase !== 'playing') return;
  if (flight[0] && !sameFlight(flight[0].state, current.state))
    flight.length = 0;
  const first = flight.findIndex(
    (sample) => current.tick - sample.tick <= WINDOW_TICKS
  );
  if (first !== 0) flight.splice(0, first === -1 ? flight.length : first);
  flight.push(current);
}

export function createPongReturnCapture() {
  const flight: Snapshot[] = [];
  let last: Snapshot | null = null;
  let missed: Snapshot | null = null;
  function clear() {
    last = null;
    missed = null;
    flight.length = 0;
    return null;
  }
  function accept(current: Snapshot) {
    if (last && !sameGame(last, current)) clear();
    if (last && current.state.feedback.points !== last.state.feedback.points) {
      if (!confirmedPoint(last.state, current.state)) missed = null;
      else if (current.state.servingToward === current.side)
        missed = playableStart(flight, current);
      flight.length = 0;
    }
    record(flight, current);
    last = current;
  }
  return (frame: ConfirmedSimulationFrame | null): PongRetry | null => {
    if (!frame) return clear();
    const current = snapshot(frame);
    if (!current) return clear();
    if (!frame.completed && current.state.phase === 'completed') return null;
    accept(current);
    if (!frame.completed) return null;
    const start = current.state.phase === 'completed' ? missed : null;
    clear();
    return start && { start, result: frame.position };
  };
}
