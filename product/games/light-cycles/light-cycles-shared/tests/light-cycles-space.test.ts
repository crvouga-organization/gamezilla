import { expect, test } from 'bun:test';
import {
  LIGHT_CYCLES_SEATS,
  lightCyclesConfig,
} from '@libs/light-cycles-shared-ts/light-cycles-config';
import { gateExit } from '@libs/light-cycles-shared-ts/light-cycles-course';
import {
  LIGHT_CYCLES_HEADINGS,
  type LightCyclesCell,
  legalHeadings,
  stepCell,
} from '@libs/light-cycles-shared-ts/light-cycles-heading';
import {
  createSpaceSearch,
  openCellIndex,
  type SpaceSearch,
} from '@libs/light-cycles-shared-ts/light-cycles-space';
import {
  initialLightCyclesState,
  type LightCyclesRider,
  type LightCyclesState,
} from '@libs/light-cycles-shared-ts/light-cycles-state';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';

function distances(
  state: LightCyclesState,
  starts: readonly LightCyclesCell[]
) {
  const result = new Map<number, number>();
  const queue: LightCyclesCell[] = [];
  function visit(cell: LightCyclesCell, distance: number) {
    const index = openCellIndex(state, cell);
    if (index === null || result.has(index)) return;
    result.set(index, distance);
    queue.push(cell);
  }
  for (const cell of starts) visit(cell, 0);
  for (const cell of queue) {
    const distance = present(
      result.get(cell.y * state.width + cell.x),
      'distance'
    );
    for (const heading of LIGHT_CYCLES_HEADINGS)
      visit(gateExit(state, stepCell(cell, heading)), distance + 1);
  }
  return result;
}

function targets(state: LightCyclesState, rider: LightCyclesRider) {
  return legalHeadings(rider.heading).map((heading) =>
    gateExit(state, stepCell(rider, heading))
  );
}

function checkScores(
  search: SpaceSearch,
  state: LightCyclesState,
  rider: LightCyclesRider
) {
  const rivals = distances(
    state,
    state.riders
      .filter((other) => other.alive && other.seat !== rider.seat)
      .flatMap((other) => targets(state, other))
  );
  for (const target of targets(state, rider)) {
    const mine = distances(state, [target]);
    let owned = 0;
    for (const [index, distance] of mine)
      if (distance < (rivals.get(index) ?? Infinity)) owned++;
    expect(search(state, rider, target, { reach: 4, contest: false })).toBe(
      mine.size === 0 ? -1 : Math.min(4, mine.size)
    );
    for (const limit of [24, 96, state.trails.length])
      expect(
        search(state, rider, target, { reach: limit, contest: true })
      ).toBe(mine.size === 0 ? -1 : Math.min(limit, owned));
  }
}

test('bot space scores match full distance maps as trails, gates, layouts and dimensions change', () => {
  const search = createSpaceSearch();
  const random = createSeededRng('arena-space').random;
  for (const round of [1, 2, 3]) {
    const start = initialLightCyclesState(
      lightCyclesConfig(),
      LIGHT_CYCLES_SEATS[4]
    );
    for (const course of [
      {},
      { gates: true },
      { circuit: true },
      { circuit: true, gates: true },
    ] as const) {
      const state = { ...start, round, ...course };
      const trails = [...state.trails]
        .map((cell) => (random() < 0.25 ? '0' : cell))
        .join('');
      for (const rider of state.riders) {
        checkScores(search, state, rider);
        checkScores(search, { ...state, trails }, rider);
      }
    }
  }
  for (const width of [3, 9, 64]) {
    const state = initialLightCyclesState(
      lightCyclesConfig({ width, height: width }),
      LIGHT_CYCLES_SEATS[2]
    );
    for (const rider of state.riders) checkScores(search, state, rider);
  }
});
