import type {
  PongInput,
  PongSide,
  PongState,
} from '@product/pong-shared/pong-state';
import type { Broken, Moment } from './arcade-match';

export const COURT = {
  width: 1200,
  height: 800,
  halfPaddle: 72,
  paddleStep: 10,
  ball: 10,
  face: { left: 83, right: 1117 },
  ticks: 60,
  lease: 18,
  hit: 36,
  serve: 480,
  fastest: 1080,
  smash: 918,
  smashPause: 2,
  steepest: 1.2,
} as const;
export const NEAR = 1e-6;
export const SIDES = ['left', 'right'] as const;

export type PongMoment = Omit<Moment, 'before' | 'after'> & {
  readonly before: PongState;
  readonly after: PongState;
};

function isPong(value: unknown): value is PongState {
  return typeof value === 'object' && value !== null && 'ball' in value;
}

function pongState(value: unknown): PongState {
  if (!isPong(value)) throw new Error('a Pong match keeps Pong states');
  return value;
}

export function pongMoment(moment: Moment): PongMoment {
  const { before, after } = moment;
  return { ...moment, before: pongState(before), after: pongState(after) };
}

export function returnsAndPoints(state: unknown): number {
  const { feedback } = pongState(state);
  return feedback.paddles + feedback.points;
}

export function other(side: PongSide): PongSide {
  return side === 'left' ? 'right' : 'left';
}

function sideOf(player: string): PongSide {
  return player === 'white' ? 'left' : 'right';
}

function within(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function broken(claim: string, evidence: unknown): Broken {
  return { claim, evidence: JSON.stringify(evidence) };
}

function isPongInput(value: unknown): value is PongInput {
  return typeof value === 'object' && value !== null && 'kind' in value;
}

function guided(moment: PongMoment, side: PongSide): PongInput | null {
  const { before, inputs, tick } = moment;
  const given = inputs
    .filter(({ playerId }) => sideOf(playerId) === side)
    .map(({ value }) => value)
    .filter(isPongInput)
    .findLast(({ kind }) => kind !== 'serve');
  if (given !== undefined) return given;
  const { input, inputTick } = before.paddles[side];
  return tick - inputTick > COURT.lease ? null : input;
}

function guidedTo(from: number, input: PongInput | null): number {
  if (input === null || input.kind === 'serve') return from;
  const wanted =
    input.kind === 'direction'
      ? from + input.direction * COURT.paddleStep
      : input.target * COURT.height;
  return within(
    from + within(wanted - from, -COURT.paddleStep, COURT.paddleStep),
    COURT.halfPaddle,
    COURT.height - COURT.halfPaddle
  );
}

export function paddlesFollowTheirPlayers(moment: PongMoment): Broken | null {
  const { before, after } = moment;
  for (const side of SIDES) {
    const { y } = after.paddles[side];
    if (y < 0 || y > COURT.height)
      return broken('a paddle left the court', { side, y });
    if (before.variant !== undefined || before.phase === 'completed') continue;
    const from = before.paddles[side].y;
    const input = guided(moment, side);
    const expected = guidedTo(from, input);
    if (Math.abs(y - expected) > NEAR)
      return broken('a paddle did not follow its player', {
        side,
        from,
        input,
        expected,
        y,
      });
  }
  return null;
}
