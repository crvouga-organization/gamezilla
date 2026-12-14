import { expect, test } from 'bun:test';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import { pongPositionCodec } from '@libs/pong-shared-ts/pong-game';
import { initialPongState } from '@libs/pong-shared-ts/pong-state';
import { freshVariant } from '@libs/pong-shared-ts/pong-variant';
import { pongCoachTip } from '../src/pong-coach';

test('Pong reads the lead from our paddle and checks the scoring variant for match point', () => {
  const start = initialPongState(pongConfig({ targetScore: 3 }), () => 0);
  const score = (left: number, right: number) => ({
    ...start,
    score: { left, right },
    feedback: { ...start.feedback, points: left + right },
  });
  const ahead = pongPositionCodec.encode(score(1, 0));
  expect(pongCoachTip(ahead, 'white')?.topic).toBe('paddleAhead');
  expect(pongCoachTip(ahead, 'black')?.topic).toBe('paddleBehind');
  const comeback = pongPositionCodec.encode({
    ...score(2, 1),
    servingToward: 'left',
    targetScore: 5,
  });
  expect(pongCoachTip(comeback, 'black')?.message).toContain('closed the gap');
  expect(pongCoachTip(comeback, 'white')?.message).toContain('still have');
  expect(
    pongCoachTip(pongPositionCodec.encode(score(2, 2)), 'white')?.topic
  ).toBe('paddleMatch');
  const tied = pongPositionCodec.encode({
    ...score(2, 2),
    variant: freshVariant({ scoring: 'deuce', spin: false }),
  });
  expect(pongCoachTip(tied, 'white')?.topic).toBe('paddleCenter');
});

test('a new serve resets the rally bonus even before the first bounce', () => {
  const config = pongConfig({ targetScore: 6 });
  const state = {
    ...initialPongState(config, () => 0),
    variant: { scoring: 'rally', spin: false, curve: 0, rally: 4, best: 4 },
    score: { left: 0, right: 3 },
    feedback: { points: 1, serves: 1, paddles: 4, walls: 0 },
  } as const;
  const waiting = pongPositionCodec.encode(state);
  expect(pongCoachTip(waiting, 'black')?.topic).toBe('paddleAhead');
  const rally = {
    ...state,
    phase: 'playing',
    countdown: 0,
    ball: { ...state.ball, vx: config.ballSpeed + 4 * config.hitAcceleration },
    feedback: { ...state.feedback, serves: 2, paddles: 8 },
  } as const;
  expect(pongCoachTip(pongPositionCodec.encode(rally), 'black')?.topic).toBe(
    'paddleMatch'
  );
  const longer = pongPositionCodec.encode({ ...rally, targetScore: 9 });
  expect(pongCoachTip(longer, 'black')?.message).toContain('3 points');
});
