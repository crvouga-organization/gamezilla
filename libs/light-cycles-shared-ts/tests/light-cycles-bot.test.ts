import { expect, test } from 'bun:test';
import {
  type LightCyclesDifficulty,
  lightCyclesBotInput,
} from '@libs/light-cycles-shared-ts/light-cycles-bot';
import {
  LIGHT_CYCLES_SEATS,
  type LightCyclesConfig,
  type LightCyclesRiderCount,
  lightCyclesConfig,
} from '@libs/light-cycles-shared-ts/light-cycles-config';
import { isReversal } from '@libs/light-cycles-shared-ts/light-cycles-heading';
import { parseLightCyclesInput } from '@libs/light-cycles-shared-ts/light-cycles-input';
import {
  initialLightCyclesState,
  type LightCyclesState,
  plannedHeading,
  trailMark,
} from '@libs/light-cycles-shared-ts/light-cycles-state';
import { createLightCyclesStep } from '@libs/light-cycles-shared-ts/light-cycles-step';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';
import {
  playLightCycles,
  randomSchedule,
  runningLightCycles,
  scheduledInputs,
  stepContext,
} from './light-cycles-fixture';

const config = lightCyclesConfig();
const bot = lightCyclesBotInput(config);
const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;

test('bot commands are valid, fenced to the round and never a reversal', () => {
  assertProperty(
    'Light Cycles bot commands',
    fc.property(
      fc.integer(),
      fc.constantFrom(2 as const, 3 as const, 4 as const),
      fc.constantFrom(...DIFFICULTIES),
      (seed, count, difficulty) => {
        const states = playLightCycles(
          config,
          LIGHT_CYCLES_SEATS[count],
          randomSchedule(seed, 600, count, 0.4)
        );
        for (const [tick, state] of states.entries())
          for (const rider of state.riders) {
            const context = stepContext(config, String(seed), tick + 1);
            const input = bot(state, rider.seat, difficulty, context);
            expect(parseLightCyclesInput(input)).toEqual(input);
            expect(input.round).toBe(state.round);
            expect(isReversal(plannedHeading(rider), input.heading)).toBe(
              false
            );
          }
      }
    )
  );
}, 60_000);

function duel(
  white: Pick<LightCyclesState['riders'][number], 'x' | 'y' | 'heading'>,
  black: Pick<LightCyclesState['riders'][number], 'x' | 'y' | 'heading'>
): LightCyclesState {
  const running = runningLightCycles(config, LIGHT_CYCLES_SEATS[2]);
  const cells = Array.from({ length: 1120 }, () => '.');
  cells[white.y * 40 + white.x] = '0';
  cells[black.y * 40 + black.x] = '1';
  return {
    ...running,
    phaseTick: 2,
    trails: cells.join(''),
    riders: [
      { ...present(running.riders[0], 'running.riders[0]'), ...white },
      { ...present(running.riders[1], 'running.riders[1]'), ...black },
    ],
  };
}

const steady = { ...stepContext(config, 'bot', 1), random: () => 0.99 };
const leaning = { ...stepContext(config, 'bot', 1), random: () => 0 };

test('a bot turns away from a wall, choosing larger Voronoi space or tiebreak on equal space', () => {
  const state = duel(
    { x: 39, y: 5, heading: 'right' },
    { x: 10, y: 20, heading: 'left' }
  );
  for (const difficulty of DIFFICULTIES)
    expect(['up', 'down']).toContain(
      bot(state, 'white', difficulty, steady).heading
    );
  for (const difficulty of ['medium', 'hard'] as const) {
    expect(bot(state, 'white', difficulty, leaning).heading).toBe('down');
    expect(bot(state, 'white', difficulty, steady).heading).toBe('down');
  }
  const oddArena = initialLightCyclesState(
    lightCyclesConfig({ width: 9, height: 9 }),
    LIGHT_CYCLES_SEATS[2]
  );
  const symmetric = {
    ...oddArena,
    phase: 'running' as const,
    phaseTick: config.movementTicks - 1,
    riders: [
      {
        ...present(oddArena.riders[0], 'white'),
        x: 8,
        y: 4,
        heading: 'right' as const,
      },
      {
        ...present(oddArena.riders[1], 'black'),
        x: 0,
        y: 4,
        heading: 'left' as const,
      },
    ],
  };
  for (const difficulty of DIFFICULTIES) {
    expect(bot(symmetric, 'white', difficulty, leaning).heading).toBe('up');
    expect(bot(symmetric, 'white', difficulty, steady).heading).toBe('down');
  }
  const cornered = duel(
    { x: 39, y: 0, heading: 'right' },
    { x: 10, y: 20, heading: 'left' }
  );
  expect(bot(cornered, 'white', 'hard', steady).heading).toBe('down');
});

test('easy bot never drives into a wall even at low random thresholds', () => {
  const wallAhead = duel(
    { x: 39, y: 5, heading: 'right' },
    { x: 10, y: 20, heading: 'left' }
  );
  for (const roll of [0, 0.01, 0.1, 0.5, 0.99]) {
    const decision = bot(wallAhead, 'white', 'easy', {
      ...stepContext(config, 'bot', 1),
      random: () => roll,
    });
    expect(['up', 'down']).toContain(decision.heading);
  }
});

test('hard bot respects checkerboard parity inside isolated chambers', () => {
  const pocketed = painted(
    duel({ x: 2, y: 2, heading: 'right' }, { x: 20, y: 20, heading: 'left' }),
    [
      { mark: '0', cells: span(0, 4, (y) => [4, y]) },
      { mark: '0', cells: span(0, 3, (x) => [x, 0]) },
      { mark: '0', cells: span(0, 3, (x) => [x, 4]) },
      {
        mark: '0',
        cells: [
          [0, 1],
          [0, 2],
          [0, 3],
          [1, 2],
          [2, 2],
        ],
      },
    ]
  );
  const pick = bot(pocketed, 'white', 'hard', steady);
  expect(['up', 'down']).toContain(pick.heading);
});

test('hard bot avoids multi-rival pinches in Trio and Quad', () => {
  const quadBase = initialLightCyclesState(config, LIGHT_CYCLES_SEATS[4]);
  const pinched = {
    ...quadBase,
    phase: 'running' as const,
    phaseTick: config.movementTicks - 1,
    riders: [
      {
        ...present(quadBase.riders[0], 'white'),
        x: 20,
        y: 14,
        heading: 'right' as const,
      },
      {
        ...present(quadBase.riders[1], 'black'),
        x: 22,
        y: 13,
        heading: 'down' as const,
      },
      {
        ...present(quadBase.riders[2], 'red'),
        x: 22,
        y: 15,
        heading: 'up' as const,
      },
      {
        ...present(quadBase.riders[3], 'blue'),
        x: 5,
        y: 5,
        heading: 'right' as const,
      },
    ],
  };
  const escape = bot(pinched, 'white', 'hard', steady);
  expect(escape.heading).not.toBe('right');
});

test('hard and medium bots steer away from a cell another rider may enter', () => {
  const state = duel(
    { x: 10, y: 5, heading: 'right' },
    { x: 12, y: 5, heading: 'left' }
  );
  expect(['up', 'down']).toContain(bot(state, 'white', 'hard', steady).heading);
  expect(['up', 'down']).toContain(
    bot(state, 'white', 'medium', steady).heading
  );
  expect(bot(state, 'white', 'easy', steady).heading).toBe('right');
});

function painted(
  state: LightCyclesState,
  runs: readonly { mark: string; cells: readonly [number, number][] }[]
): LightCyclesState {
  const cells = state.trails.split('');
  for (const run of runs)
    for (const [x, y] of run.cells) cells[y * 40 + x] = run.mark;
  return { ...state, trails: cells.join('') };
}

function span(
  from: number,
  to: number,
  at: (step: number) => [number, number]
): [number, number][] {
  return Array.from({ length: to - from + 1 }, (_, step) => at(from + step));
}

test('medium and hard bots do not ride into a corridor a rival can seal first', () => {
  const state = painted(
    duel({ x: 29, y: 10, heading: 'right' }, { x: 20, y: 8, heading: 'left' }),
    [
      { mark: '0', cells: span(10, 29, (x) => [x, 10]) },
      { mark: '1', cells: span(8, 20, (y) => [30, y]) },
      { mark: '1', cells: span(20, 30, (x) => [x, 8]) },
    ]
  );
  for (const random of [leaning, steady])
    for (const difficulty of ['medium', 'hard'] as const)
      expect(bot(state, 'white', difficulty, random).heading).toBe('down');
});

test('a bot only decides on the tick before a movement step', () => {
  const state = duel(
    { x: 39, y: 5, heading: 'right' },
    { x: 10, y: 20, heading: 'left' }
  );
  for (const phaseTick of [0, 1, 3, 4])
    expect(bot({ ...state, phaseTick }, 'white', 'hard', steady).heading).toBe(
      'right'
    );
  const countdown = initialLightCyclesState(config, LIGHT_CYCLES_SEATS[2]);
  expect(bot(countdown, 'black', 'hard', steady).heading).toBe('left');
  expect(() => bot(countdown, 'red', 'hard', steady)).toThrow();
});

function survival(
  chosen: LightCyclesConfig,
  count: LightCyclesRiderCount,
  difficulty: LightCyclesDifficulty | 'straight',
  seed: string
): number[] {
  const step = createLightCyclesStep(chosen);
  let state = initialLightCyclesState(chosen, LIGHT_CYCLES_SEATS[count]);
  const survived: number[] = [];
  for (let tick = 1; tick <= 6000 && state.phase !== 'completed'; tick++) {
    const context = stepContext(chosen, seed, tick);
    const before: LightCyclesState = state;
    const turns =
      difficulty === 'straight'
        ? []
        : before.seats.map((seat) => ({
            seat,
            heading: bot(before, seat, difficulty, context).heading,
          }));
    state = step(before, scheduledInputs(before, turns, tick), context);
    if (before.phase === 'running' && state.phase !== 'running')
      for (const seat of state.seats)
        survived.push(state.trails.split(trailMark(seat)).length - 2);
  }
  return survived;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

test('bots survive at least as long as straight-only riders on average', () => {
  const chosen = lightCyclesConfig({ targetScore: 2, maxRounds: 4 });
  for (const count of [2, 3, 4] as const) {
    const straight = mean(survival(chosen, count, 'straight', 'compare'));
    for (const difficulty of DIFFICULTIES) {
      const steered = mean(survival(chosen, count, difficulty, 'compare'));
      expect(steered).toBeGreaterThanOrEqual(straight);
    }
  }
}, 60_000);
