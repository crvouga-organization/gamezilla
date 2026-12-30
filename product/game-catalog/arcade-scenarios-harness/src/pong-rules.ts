import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { SimulationInput } from '@platform/turn-game-shared/simulation';
import type { PongInput, PongState } from '@product/pong-shared/pong-state';
import type { ArcadeLaw } from './arcade-invariants';
import { arcadeLaw } from './arcade-invariants';
import type { Broken, Moment } from './arcade-match';
import { pointsFollowAMissedBall, theBallKeepsItsCourse } from './ball-course';
import type { PongMoment } from './pong-court';
import {
  broken,
  COURT,
  NEAR,
  other,
  paddlesFollowTheirPlayers,
  pongMoment,
  SIDES,
} from './pong-court';

const EXTRA_POINTS = 5;
const TICK_MS = 1000 / COURT.ticks;

function decided({ score, targetScore, variant, feedback }: PongState) {
  if (variant?.scoring === 'survival') return feedback.points >= targetScore;
  return SIDES.some((side) => {
    const own = score[side];
    if (own < targetScore) return false;
    return (
      variant?.scoring !== 'deuce' ||
      own >= score[other(side)] + 2 ||
      own >= targetScore + EXTRA_POINTS
    );
  });
}

function theTargetEndsTheMatch({ after }: PongMoment): Broken | null {
  const over = after.phase === 'completed';
  if (over !== decided(after))
    return broken('a match does not end exactly when its target is reached', {
      score: after.score,
      target: after.targetScore,
      phase: after.phase,
    });
  if (!over) return null;
  const { left, right } = after.score;
  const winner =
    after.variant?.scoring === 'survival'
      ? null
      : left > right
        ? 'left'
        : 'right';
  return after.winner === winner
    ? null
    : broken('the match was not won by the player with more points', {
        score: after.score,
        winner: after.winner,
      });
}

function playStartsWithAServe({ before, after }: PongMoment): Broken | null {
  if (before.phase !== 'countdown') return null;
  const evidence = { before: before.countdown, after: after.countdown };
  if (after.phase === 'countdown')
    return after.countdown === before.countdown - 1
      ? null
      : broken('a countdown did not count one tick', evidence);
  const { x, y, vx, vy } = after.ball;
  const toward = after.servingToward === 'left' ? vx < 0 : vx > 0;
  const speed = Math.hypot(vx, vy);
  const centred = x === COURT.width / 2 && y === COURT.height / 2;
  return centred &&
    toward &&
    (before.variant !== undefined || Math.abs(speed - COURT.serve) < NEAR)
    ? null
    : broken('a serve does not start in the middle toward the receiver', {
        ball: after.ball,
        toward: after.servingToward,
      });
}

type Turn = (state: PongState) => PongState;

function mirroredInput(input: PongInput): PongInput {
  if (input.kind === 'direction')
    return {
      kind: 'direction',
      direction: input.direction === 0 ? 0 : input.direction === 1 ? -1 : 1,
    };
  return input.kind === 'target'
    ? { kind: 'target', target: 1 - input.target }
    : input;
}

const upsideDown: Turn = (state) => {
  const paddle = (side: 'left' | 'right') => ({
    ...state.paddles[side],
    y: COURT.height - state.paddles[side].y,
    input: mirroredInput(state.paddles[side].input),
  });
  return {
    ...state,
    ball: {
      ...state.ball,
      y: COURT.height - state.ball.y,
      vy: -state.ball.vy,
    },
    paddles: { left: paddle('left'), right: paddle('right') },
  };
};

const otherWayRound: Turn = (state) => ({
  ...state,
  servingToward: other(state.servingToward),
  winner: state.winner === null ? null : other(state.winner),
  score: { left: state.score.right, right: state.score.left },
  paddles: { left: state.paddles.right, right: state.paddles.left },
  ball: {
    ...state.ball,
    x: COURT.width - state.ball.x,
    vx: -state.ball.vx,
  },
});

function rounded(state: unknown): string {
  return JSON.stringify(state, (key, value: unknown) =>
    key === 'stats'
      ? undefined
      : typeof value === 'number'
        ? Math.round(value * 1e4) / 1e4 + 0
        : value
  );
}

function swapped(input: SimulationInput<unknown>): SimulationInput<unknown> {
  return {
    ...input,
    playerId: input.playerId === 'white' ? 'black' : 'white',
  };
}

function flippedTarget(control: object) {
  if (!('target' in control) || typeof control.target !== 'number')
    throw new Error('Expected a paddle target');
  return { kind: 'target', target: 1 - control.target };
}

function flipped(
  input: SimulationInput<unknown>,
  simulation: RegisteredSimulation
): SimulationInput<unknown> {
  const control = input.value;
  if (typeof control !== 'object' || control === null)
    throw new Error('Expected a paddle control');
  const value =
    'direction' in control && typeof control.direction === 'number'
      ? { kind: 'direction', direction: 0 - control.direction }
      : flippedTarget(control);
  return { ...input, value: simulation.parseInput(value) };
}

function mirrorsAgree(
  { tick, before, after, inputs }: PongMoment,
  simulation: RegisteredSimulation
): Broken | null {
  const served = after.feedback.serves !== before.feedback.serves;
  if (before.variant !== undefined || served) return null;
  const vertical = tick % 2 === 0;
  const turn = vertical ? upsideDown : otherWayRound;
  const mirrored = simulation.step(
    turn(before),
    inputs.map((input) =>
      vertical ? flipped(input, simulation) : swapped(input)
    ),
    {
      tick,
      deltaMs: TICK_MS,
      elapsedMs: tick * TICK_MS,
      random: () => 0.5,
    }
  );
  const expected = rounded(turn(after));
  const shown = rounded(mirrored);
  return shown === expected
    ? null
    : broken('a mirrored match does not give the mirrored result', {
        mirror: vertical ? 'top and bottom' : 'left and right',
        expected,
        shown,
      });
}

type PongCheck = (
  moment: PongMoment,
  simulation: RegisteredSimulation
) => Broken | null;

function pongLaw(
  claim: {
    readonly id: string;
    readonly contract: string;
    readonly basis: string;
  },
  ...checks: readonly PongCheck[]
): ArcadeLaw {
  return arcadeLaw(
    {
      ...claim,
      trust: 'proven',
      evidence: 'the tick with the court before and after it',
    },
    (moment: Moment, simulation) => {
      const seen = pongMoment(moment);
      for (const check of checks) {
        const found = check(seen, simulation);
        if (found !== null) return found;
      }
      return null;
    }
  );
}

const SCORING = 'product/games/pong/specs/pong-scoring.feature';

export const PONG_LAWS: readonly ArcadeLaw[] = [
  pongLaw(
    {
      id: 'pong.paddles-follow-their-players',
      contract:
        'Each player guides their own paddle within the court, never faster than a paddle can go, and a paddle without guidance stops.',
      basis: 'product/games/pong/specs/pong-shared-control.feature',
    },
    paddlesFollowTheirPlayers
  ),
  pongLaw(
    {
      id: 'pong.the-ball-keeps-its-course',
      contract:
        'The ball flies straight between contacts, passes a paddle that does not reach it and comes back faster from one that does. A smash, a return at 85 % of the top speed or more, first holds it for two ticks.',
      basis:
        'product/game-catalog/arcade-scenarios-harness/tests/pong-flight.test.ts and product/games/pong/pong-shared/tests/pong-return-reference.test.ts',
    },
    theBallKeepsItsCourse
  ),
  pongLaw(
    {
      id: 'pong.points-follow-a-missed-ball',
      contract:
        'A ball passing a paddle gives the other player the point, and nothing else does.',
      basis: SCORING,
    },
    pointsFollowAMissedBall
  ),
  pongLaw(
    {
      id: 'pong.the-target-ends-the-match',
      contract:
        'A match ends exactly when the target score is reached, for the player who reached it.',
      basis: SCORING,
    },
    theTargetEndsTheMatch
  ),
  pongLaw(
    {
      id: 'pong.a-countdown-ends-with-a-serve',
      contract:
        'Every countdown runs down one tick at a time and ends with a serve from the middle.',
      basis: SCORING,
    },
    playStartsWithAServe
  ),
  pongLaw(
    {
      id: 'pong.mirrored-play-mirrors-the-result',
      contract:
        'Turning the classic court upside down or swapping its sides turns the course of the match in the same way.',
      basis:
        'product/game-catalog/arcade-scenarios-harness/tests/pong-flight.test.ts',
    },
    mirrorsAgree
  ),
];
