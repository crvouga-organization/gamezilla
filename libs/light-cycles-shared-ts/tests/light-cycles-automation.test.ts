import { expect, test } from 'bun:test';
import { lightCyclesConfig } from '@libs/light-cycles-shared-ts/light-cycles-config';
import { lightCyclesDuelShared } from '@libs/light-cycles-shared-ts/light-cycles-game';
import { parseLightCyclesInput } from '@libs/light-cycles-shared-ts/light-cycles-input';
import { lightCyclesStart } from '@libs/light-cycles-shared-ts/light-cycles-position';
import {
  createLightCyclesInterpolation,
  lightCyclesGlide,
  lightCyclesTicksSinceMove,
} from '@libs/light-cycles-shared-ts/light-cycles-step';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { playFrom, runningLightCycles } from './light-cycles-fixture';

const config = lightCyclesConfig();
const simulation = present(
  lightCyclesDuelShared.registration.simulation,
  'Light Cycles simulation'
);
const driver = present(
  lightCyclesDuelShared.automation?.continuous,
  'Light Cycles automation'
);

function completedDuelPosition(): string {
  const running = runningLightCycles(config, ['white', 'black']);
  const cells = Array.from({ length: config.width * config.height }, () => '.');
  cells[39] = '0';
  cells[10 * config.width + 20] = '1';
  const matchPoint = {
    ...running,
    round: config.targetScore,
    phaseTick: 2,
    scores: [0, config.targetScore - 1],
    trails: cells.join(''),
    riders: [
      {
        ...present(running.riders[0], 'running.riders[0]'),
        x: 39,
        y: 0,
        heading: 'right' as const,
      },
      {
        ...present(running.riders[1], 'running.riders[1]'),
        x: 20,
        y: 10,
        heading: 'left' as const,
      },
    ],
  };
  const endedStates = playFrom(config, matchPoint, [
    [],
    ...Array.from({ length: config.roundOverTicks }, () => []),
  ]);
  return simulation.codec.encode(present(endedStates.at(-1), 'ended state'));
}

test('continuous automation chooses valid headings for running states and skips invalid or ended states', () => {
  const running = runningLightCycles(config, ['white', 'black']);
  const encoded = simulation.codec.encode(running);
  const chosen = driver.choose(encoded, 'white', {
    elapsedMs: Math.ceil(driver.intervalMs * 2),
    random: () => 0.5,
    strength: 'hard',
  });
  expect(chosen).not.toBeNull();
  expect(parseLightCyclesInput(present(chosen, 'chosen input'))).not.toBeNull();

  const defaultStrength = driver.choose(encoded, 'black', {
    elapsedMs: 0,
    random: () => 0.25,
  });
  expect(defaultStrength).not.toBeNull();

  expect(
    driver.choose('not-a-position', 'white', {
      elapsedMs: 0,
      random: () => 0.5,
    })
  ).toBeNull();

  expect(
    driver.choose(completedDuelPosition(), 'white', {
      elapsedMs: 0,
      random: () => 0.5,
    })
  ).toBeNull();
});

test('ticks-since-move and glide cover countdown, running, explicit glide, and round-over states', () => {
  expect(
    lightCyclesTicksSinceMove({ phase: 'countdown', phaseTick: 5 }, 3)
  ).toBeNull();
  expect(
    lightCyclesTicksSinceMove({ phase: 'running', phaseTick: 2 }, 3)
  ).toBeNull();
  expect(lightCyclesTicksSinceMove({ phase: 'running', phaseTick: 4 }, 3)).toBe(
    1
  );
  expect(
    lightCyclesTicksSinceMove({ phase: 'round-over', phaseTick: 2 }, 3)
  ).toBe(2);

  expect(
    lightCyclesGlide({ phase: 'running', phaseTick: 1, glide: 0.75 }, 3)
  ).toBe(0.75);
  expect(lightCyclesGlide({ phase: 'running', phaseTick: 1 }, 3)).toBeNull();
  expect(lightCyclesGlide({ phase: 'running', phaseTick: 5 }, 3)).toBeCloseTo(
    2 / 3
  );
  expect(lightCyclesGlide({ phase: 'round-over', phaseTick: 9 }, 3)).toBe(1);
  expect(() =>
    lightCyclesGlide({ phase: 'running', phaseTick: 3 }, 0)
  ).toThrow();
});

test('interpolation glides smoothly across movement ticks and snaps across rounds', () => {
  const interpolate = createLightCyclesInterpolation(config);
  const start = lightCyclesStart(2, 3);
  const runA = { ...start, phase: 'running' as const, phaseTick: 3 };
  const runB = { ...start, phase: 'running' as const, phaseTick: 5 };
  const runAfterMove = { ...start, phase: 'running' as const, phaseTick: 7 };

  expect(interpolate(runA, runB, 0.5).glide).toBeCloseTo(1 / 3);
  expect(interpolate(runA, runB, 1)).toEqual(runB);
  expect(interpolate(runB, runAfterMove, 0.75).glide).toBeCloseTo(1 / 6);

  const beforeFirstMove = { ...start, phase: 'running' as const, phaseTick: 1 };
  const stillBefore = { ...start, phase: 'running' as const, phaseTick: 2 };
  expect(interpolate(beforeFirstMove, stillBefore, 0.5)).toEqual(
    beforeFirstMove
  );

  const nextRound = { ...runA, round: 2 };
  expect(interpolate(runA, nextRound, 0.4)).toEqual(runA);
  expect(interpolate(runA, nextRound, 1)).toEqual(nextRound);

  const countdownToRun = interpolate(start, runA, 0.5);
  expect(countdownToRun).toEqual(start);
});
