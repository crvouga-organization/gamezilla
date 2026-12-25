import { expect, test } from 'bun:test';
import { lightCyclesConfig } from '@libs/light-cycles-shared-ts/light-cycles-config';
import { lightCyclesStart } from '@libs/light-cycles-shared-ts/light-cycles-position';
import type {
  LightCyclesRider,
  LightCyclesState,
} from '@libs/light-cycles-shared-ts/light-cycles-state';
import { createLightCyclesStep } from '@libs/light-cycles-shared-ts/light-cycles-step';
import { afterOneTick, gridOf } from '../src/light-cycles-grid';

const step = createLightCyclesStep(lightCyclesConfig());
const context = {
  tick: 1,
  elapsedMs: 1000 / 30,
  deltaMs: 1000 / 30,
  random: () => 0,
};

function arenaWith(
  riders: readonly LightCyclesRider[],
  options: {
    readonly phaseTick: number;
    readonly trailLimit?: number;
    readonly torus?: true;
    readonly speed?: 'chill' | 'hyper';
    readonly storm?: number;
  }
): LightCyclesState {
  const base = lightCyclesStart(2, 3, {
    ...(options.trailLimit !== undefined
      ? { trailLimit: options.trailLimit }
      : {}),
  });
  const cells = Array.from({ length: base.width * base.height }, () => '.');
  const tails = riders.map((rider, index) => {
    const cell = rider.y * base.width + rider.x;
    cells[cell] = String(index);
    return [cell];
  });
  return {
    ...base,
    phase: 'running',
    phaseTick: options.phaseTick,
    riders,
    trails: cells.join(''),
    ...(options.trailLimit !== undefined ? { tails } : {}),
    ...(options.torus ? { torus: true } : {}),
    ...(options.speed !== undefined ? { speed: options.speed } : {}),
    ...(options.storm !== undefined ? { storm: options.storm } : {}),
  };
}

function rider(
  seat: 'white' | 'black',
  x: number,
  y: number,
  heading: 'up' | 'down' | 'left' | 'right'
): LightCyclesRider {
  return { seat, x, y, heading, alive: true, turns: [] };
}

test('decaying-trail referee closes the perimeter at one minute and every 45 ticks after', () => {
  const beforeClose = arenaWith(
    [rider('white', 2, 0, 'right'), rider('black', 24, 2, 'down')],
    { phaseTick: 1795, trailLimit: 24, torus: true, speed: 'chill' }
  );
  const movedBefore = step(beforeClose, [], context);
  expect(afterOneTick(beforeClose, [])).toEqual(gridOf(movedBefore));
  expect(movedBefore.riders[0]).toMatchObject({ x: 3, y: 0, alive: true });

  const atOneMinute = arenaWith(
    [rider('white', 2, 0, 'right'), rider('black', 24, 2, 'down')],
    { phaseTick: 1799, trailLimit: 24, torus: true, speed: 'chill' }
  );
  const closedRingOne = step(atOneMinute, [], context);
  expect(afterOneTick(atOneMinute, [])).toEqual(gridOf(closedRingOne));
  expect(closedRingOne.riders[0]).toMatchObject({ x: 2, y: 0, alive: false });
  expect(closedRingOne.riders[1]).toMatchObject({ x: 24, y: 3, alive: true });

  const steppingInward = arenaWith(
    [rider('white', 1, 0, 'down'), rider('black', 0, 5, 'left')],
    { phaseTick: 1799, trailLimit: 24, torus: true, speed: 'chill' }
  );
  const inwardResult = step(steppingInward, [], context);
  expect(afterOneTick(steppingInward, [])).toEqual(gridOf(inwardResult));
  expect(inwardResult.riders[0]).toMatchObject({ x: 1, y: 1, alive: true });
  expect(inwardResult.riders[1]).toMatchObject({ x: 0, y: 5, alive: false });

  const ringTwo = arenaWith(
    [rider('white', 2, 1, 'right'), rider('black', 24, 2, 'down')],
    { phaseTick: 1844, trailLimit: 24, torus: true, storm: 1 }
  );
  const closedRingTwo = step(ringTwo, [], context);
  expect(afterOneTick(ringTwo, [])).toEqual(gridOf(closedRingTwo));
  expect(closedRingTwo.riders[0]).toMatchObject({ x: 2, y: 1, alive: false });
  expect(closedRingTwo.riders[1]).toMatchObject({ x: 24, y: 3, alive: true });
});

test('infinite-trail referee keeps the outer edge open past one minute', () => {
  const infinite = arenaWith(
    [rider('white', 2, 0, 'right'), rider('black', 24, 2, 'down')],
    { phaseTick: 1799, torus: true, speed: 'chill' }
  );
  const moved = step(infinite, [], context);
  expect(afterOneTick(infinite, [])).toEqual(gridOf(moved));
  expect(moved.riders[0]).toMatchObject({ x: 3, y: 0, alive: true });
});
