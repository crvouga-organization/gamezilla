import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';
import {
  LIGHT_CYCLES_SEATS,
  lightCyclesConfig,
} from '@product/light-cycles-shared/light-cycles-config';
import { gateExit } from '@product/light-cycles-shared/light-cycles-course';
import {
  LIGHT_CYCLES_HEADINGS,
  type LightCyclesCell,
  legalHeadings,
  stepCell,
} from '@product/light-cycles-shared/light-cycles-heading';
import {
  createSpaceSearch,
  openCellIndex,
  type SpaceSearch,
} from '@product/light-cycles-shared/light-cycles-space';
import {
  initialLightCyclesState,
  type LightCyclesRider,
  type LightCyclesState,
} from '@product/light-cycles-shared/light-cycles-state';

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

test('a search first used during a storm tracks shrinking edges and rollback', () => {
  const search = createSpaceSearch();
  const start = initialLightCyclesState(
    lightCyclesConfig({ width: 28, height: 20 }),
    LIGHT_CYCLES_SEATS[2]
  );
  const arena = { ...start, arena: 'storm', torus: true } as const;
  for (const storm of [3, 4, 7, 10, 2, 0, 1]) {
    const state = { ...arena, storm };
    for (const rider of state.riders) checkScores(search, state, rider);
  }
});
