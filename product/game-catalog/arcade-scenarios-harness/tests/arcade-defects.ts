import { present } from '@platform/assert-shared/present';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { SimulationInput } from '@platform/turn-game-shared/simulation';
import type { SimulationHarnessGame } from '@product/game-session-harness/harness-game';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';
import type { PongState } from '@product/pong-shared/pong-state';
import { arcadeTarget } from '../src/arcade-target';
import { lawsOf, REAL_TIME_GAMES } from '../src/targets';

type Change = (correct: RegisteredSimulation) => Partial<RegisteredSimulation>;

function gameNamed(id: string): SimulationHarnessGame {
  return present(
    REAL_TIME_GAMES.find(({ shared }) => shared.id === id),
    `${id} is a registered real-time game`
  );
}

function pongState(value: unknown): value is PongState {
  return typeof value === 'object' && value !== null && 'ball' in value;
}

function ridersState(value: unknown): value is LightCyclesState {
  return typeof value === 'object' && value !== null && 'riders' in value;
}

function pongStep(
  change: (before: PongState, after: PongState, tick: number) => PongState
): Change {
  return ({ step }) => ({
    step: (state, inputs, context) => {
      const next = step(state, inputs, context);
      return pongState(state) && pongState(next)
        ? change(state, next, context.tick)
        : next;
    },
  });
}

function ridersStep(
  change: (
    before: LightCyclesState,
    after: LightCyclesState
  ) => LightCyclesState
): Change {
  return ({ step }) => ({
    step: (state, inputs, context) => {
      const next = step(state, inputs, context);
      return ridersState(state) && ridersState(next)
        ? change(state, next)
        : next;
    },
  });
}

function extraWall(state: PongState): PongState {
  const { feedback } = state;
  return { ...state, feedback: { ...feedback, walls: feedback.walls + 1 } };
}

function countsItsOwnSteps(): Change {
  let steps = 0;
  return pongStep((_before, after) => {
    steps += 1;
    return steps % 97 === 0 ? extraWall(after) : after;
  });
}

function remembersTheLatestTick(): Change {
  let latest = 0;
  return pongStep((_before, after, tick) => {
    const again = tick < latest;
    latest = Math.max(latest, tick);
    return again && after.phase === 'playing' ? extraWall(after) : after;
  });
}

const givesAnotherReasonEachTime: Change = ({ result }) => {
  let asked = 0;
  return {
    result: (state) => {
      const outcome = result(state);
      asked += 1;
      return outcome === null
        ? null
        : { ...outcome, reason: `answer ${String(asked)}` };
    },
  };
};

const storesAnything: Change = ({ codec }) => ({
  codec: {
    encode: (state) => {
      try {
        return codec.encode(state);
      } catch {
        return `raw:${JSON.stringify(state)}`;
      }
    },
    decode: (text) => {
      const raw: unknown = text.startsWith('raw:')
        ? JSON.parse(text.slice(4))
        : codec.decode(text);
      return raw;
    },
  },
});

const readsOnlyCachedCountdowns: Change = ({ codec }) => {
  let cached: string | undefined;
  return {
    codec: {
      encode: (state) => {
        cached = codec.encode(state);
        return cached;
      },
      decode: (text) => {
        const state = codec.decode(text);
        return text !== cached &&
          pongState(state) &&
          state.countdown > 0 &&
          state.countdown < 180
          ? null
          : state;
      },
    },
  };
};

function steps(change: (correct: RegisteredSimulation) => Change): Change {
  return (correct) => change(correct)(correct);
}

function both(first: Change, second: Change): Change {
  return (correct) => ({ ...first(correct), ...second(correct) });
}

const runsTooFast = pongStep((before, after) => {
  const { left } = after.paddles;
  const from = before.paddles.left.y;
  const y = Math.min(728, Math.max(72, from + (left.y - from) * 1.5));
  return { ...after, paddles: { ...after.paddles, left: { ...left, y } } };
});

const keepsItsSpeed = pongStep((before, after) => {
  if (after.feedback.paddles === before.feedback.paddles) return after;
  const { ball } = after;
  const slower =
    Math.hypot(before.ball.vx, before.ball.vy) / Math.hypot(ball.vx, ball.vy);
  return {
    ...after,
    ball: { ...ball, vx: ball.vx * slower, vy: ball.vy * slower },
  };
});

const restsForTooLong = pongStep((before, after) => {
  const { stats } = after;
  return stats === undefined || before.stats?.freeze !== 1
    ? after
    : { ...after, stats: { ...stats, freeze: 1 } };
});

const scoresTheWrongWay = pongStep((before, after) => {
  if (after.feedback.points === before.feedback.points) return after;
  if (after.phase === 'completed') return after;
  const { left, right } = before.score;
  return {
    ...after,
    score: {
      left: left + after.score.right - right,
      right: right + after.score.left - left,
    },
  };
});

const playsOnAfterTheTarget = pongStep((before, after) =>
  after.phase === 'completed' && before.phase === 'playing'
    ? { ...after, phase: 'countdown', countdown: 60, winner: null }
    : after
);

const servesTheOtherWay = pongStep((before, after) =>
  after.feedback.serves === before.feedback.serves
    ? after
    : { ...after, ball: { ...after.ball, vx: -after.ball.vx } }
);

const countsOnlyTheTopWall = pongStep((before, after) =>
  after.feedback.walls > before.feedback.walls && after.ball.vy < 0
    ? {
        ...after,
        feedback: { ...after.feedback, walls: before.feedback.walls },
      }
    : after
);

const leavesTheCourt = pongStep((_before, after) =>
  after.phase === 'playing' && after.ball.vy > 0
    ? { ...after, ball: { ...after.ball, y: 900 } }
    : after
);

const forgetsTheSecondTurn: Change = ({ step }) => ({
  step: (state, inputs, context) => {
    const waiting = (seat: string): number =>
      ridersState(state)
        ? (state.riders.find((rider) => rider.seat === seat)?.turns.length ?? 0)
        : 0;
    const heard = (input: SimulationInput<unknown>): boolean =>
      waiting(input.playerId) === 0;
    return step(state, inputs.filter(heard), context);
  },
});

const revivesRiders = ridersStep((before, after) =>
  after.phase === 'running' &&
  before.phase === 'running' &&
  after.phaseTick % 30 === 0
    ? {
        ...after,
        crashes: [],
        riders: after.riders.map((rider) => ({ ...rider, alive: true })),
      }
    : after
);

const rewardsTheOther = ridersStep((before, after) =>
  before.phase === 'running' && after.phase === 'round-over'
    ? {
        ...after,
        scores: after.scores.map(
          (_, index) =>
            (before.scores[index] ?? 0) +
            1 -
            ((after.scores[index] ?? 0) - (before.scores[index] ?? 0))
        ),
      }
    : after
);

const catchesTheBallForGood = pongStep((_before, after) =>
  after.variant?.obstacles === undefined
    ? after
    : { ...after, variant: { ...after.variant, obstacles: undefined } }
);

const staysBetweenTwoRounds = ridersStep((before, after) =>
  before.phase === 'round-over' ? before : after
);

type Known = readonly [
  name: string,
  breaks: string,
  change: Change,
  game?: string,
];

const KNOWN: readonly Known[] = [
  [
    'lets the ball leave the court',
    'arcade.every-moment-can-be-stored',
    leavesTheCourt,
  ],
  [
    'only reads a running countdown from its cache',
    'arcade.every-moment-can-be-stored',
    readsOnlyCachedCountdowns,
  ],
  [
    'counts its own steps',
    'arcade.same-inputs-give-the-same-game',
    steps(countsItsOwnSteps),
  ],
  [
    'plays an earlier tick differently the second time',
    'arcade.rollback-equals-straight-play',
    steps(remembersTheLatestTick),
  ],
  [
    'gives another reason each time it is asked',
    'arcade.finished-matches-stay-finished',
    givesAnotherReasonEachTime,
  ],
  [
    'reads anything as an input',
    'arcade.impossible-inputs-are-refused',
    ({ parseInput }) => ({
      parseInput: (value) =>
        parseInput(value) ?? { kind: 'direction', direction: 0 },
    }),
  ],
  [
    'lets its bot steer five times as hard',
    'arcade.bots-steer-like-players',
    ({ bots }) => ({
      bots: {
        ...present(bots, 'Pong has bots'),
        input: () => ({ kind: 'direction', direction: 5 }),
      },
    }),
  ],
  [
    'moves one paddle too fast',
    'pong.paddles-follow-their-players',
    runsTooFast,
  ],
  [
    'returns a ball without speeding it up',
    'pong.the-ball-keeps-its-course',
    keepsItsSpeed,
  ],
  [
    'holds the ball for good after a smash',
    'pong.the-ball-keeps-its-course',
    restsForTooLong,
  ],
  [
    'gives the point to the wrong player',
    'pong.points-follow-a-missed-ball',
    scoresTheWrongWay,
  ],
  [
    'plays on after the target',
    'pong.the-target-ends-the-match',
    both(playsOnAfterTheTarget, storesAnything),
  ],
  [
    'serves away from the receiver',
    'pong.a-countdown-ends-with-a-serve',
    servesTheOtherWay,
  ],
  [
    'counts only the top wall',
    'pong.mirrored-play-mirrors-the-result',
    countsOnlyTheTopWall,
  ],
  [
    'throws the ball in a circle between its portals',
    'arcade.play-goes-on',
    catchesTheBallForGood,
  ],
  [
    'never starts the next round',
    'arcade.play-goes-on',
    staysBetweenTwoRounds,
    'light-cycles',
  ],
  [
    'forgets the second of two quick turns',
    'light-cycles.riders-follow-the-rules',
    forgetsTheSecondTurn,
    'light-cycles',
  ],
  [
    'lets crashed riders ride on',
    'light-cycles.crashed-riders-stay-crashed',
    both(revivesRiders, storesAnything),
    'light-cycles-3',
  ],
  [
    'gives the round win to the crashed rider',
    'light-cycles.the-last-rider-wins-the-round',
    both(rewardsTheOther, storesAnything),
    'light-cycles',
  ],
];

export const MATCH_RECOVERY_DEFECTS: readonly KnownDefect[] =
  REAL_TIME_GAMES.map((game) => {
    const laws = lawsOf(game);
    return {
      name: `a resumed ${game.label} server that forgot the input numbers in its snapshot`,
      breaks: 'arcade.accepted-controls-confirmed',
      faulty: arcadeTarget(game, {
        laws,
        suffix: '@defect',
        fault: { resume: (saved) => ({ ...saved, acknowledged: {} }) },
      }),
      correct: arcadeTarget(game, { laws }),
    };
  });

export const ARCADE_DEFECTS: readonly KnownDefect[] = KNOWN.map(
  ([name, breaks, change, id = 'pong']) => {
    const game = gameNamed(id);
    const laws = lawsOf(game);
    return {
      name: `a game that ${name}`,
      breaks,
      faulty: arcadeTarget(game, {
        laws,
        suffix: '@defect',
        fault: {
          simulation: (correct) => ({ ...correct, ...change(correct) }),
        },
      }),
      correct: arcadeTarget(game, { laws }),
    };
  }
);
