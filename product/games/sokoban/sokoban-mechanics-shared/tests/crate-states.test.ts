import { expect, test } from 'bun:test';
import {
  addCrateState,
  type CrateStates,
  crateAt,
  cratesOf,
  createCrateStates,
  factOf,
  findCrateState,
  markOf,
  placeCrates,
  setFact,
  sortMovedCrate,
} from '../src/crate-states';
import { crateGridOf } from '../src/sokoban-grid';

function openGrid(width: number, height = width) {
  return crateGridOf({
    width,
    height,
    squares: Array.from({ length: width * height }, () => 'floor'),
  });
}

function keyOf(crates: readonly number[], mark: number): string {
  return `${mark}|${[...crates].sort((a, b) => a - b).join(',')}`;
}

function randomPicks(seed: number): (choices: number) => number {
  let state = seed;
  return (choices) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * choices);
  };
}

function visitNeighbour(
  states: CrateStates,
  known: Map<string, number>,
  pick: (choices: number) => number
): void {
  const parent = pick(states.count);
  const index = pick(states.crateCount);
  const from = crateAt(states, parent, index);
  const to = pick(64);
  const mark = pick(3);
  placeCrates(states, parent);
  if (states.occupied[to] === 1) return;
  states.occupied[from] = 0;
  states.occupied[to] = 1;
  const crates = cratesOf(states, parent).with(index, to);
  const key = keyOf(crates, mark);
  const move = { parent, index, from, to };
  expect(findCrateState(states, move, mark)).toBe(known.get(key) ?? -1);
  if (known.has(key)) return;
  const row = addCrateState(states, move, mark);
  known.set(key, row);
  expect(cratesOf(states, row)).toEqual(crates);
  expect(findCrateState(states, move, mark)).toBe(row);
}

test('every arrangement is found again, and only it, however many there are', () => {
  const states = createCrateStates({
    grid: openGrid(8),
    crates: [9, 18, 27],
    mark: 0,
    facts: [],
  });
  const known = new Map([[keyOf([9, 18, 27], 0), 0]]);
  const pick = randomPicks(20);
  for (let visit = 0; visit < 12_000; visit += 1)
    visitNeighbour(states, known, pick);
  expect(states.count).toBe(known.size);
  expect(states.count).toBeGreaterThan(8_000);
  for (const [key, row] of known)
    expect(keyOf(cratesOf(states, row), markOf(states, row))).toBe(key);
});

test('the same crates in another order are the same arrangement, but not with another mark', () => {
  const states = createCrateStates({
    grid: openGrid(4),
    crates: [1, 2],
    mark: 7,
    facts: [],
  });
  placeCrates(states, 0);
  const swapped = { parent: 0, index: 0, from: 1, to: 5 };
  states.occupied[1] = 0;
  states.occupied[5] = 1;
  const row = addCrateState(states, swapped, 7);
  placeCrates(states, row);
  states.occupied[2] = 0;
  states.occupied[1] = 1;
  const other = addCrateState(
    states,
    { parent: row, index: 1, from: 2, to: 1 },
    7
  );
  placeCrates(states, other);
  states.occupied[5] = 0;
  states.occupied[2] = 1;
  const back = { parent: other, index: 0, from: 5, to: 2 };
  expect(findCrateState(states, back, 7)).toBe(0);
  expect(findCrateState(states, back, 8)).toBe(-1);
});

test('arrangements that hash alike are still told apart', () => {
  const states = createCrateStates({
    grid: openGrid(8),
    crates: [9, 18, 27],
    mark: 0,
    facts: [],
  });
  states.squareKeys.fill(0);
  const known = new Map([[keyOf([9, 18, 27], 0), 0]]);
  const pick = randomPicks(21);
  for (let visit = 0; visit < 3_000; visit += 1)
    visitNeighbour(states, known, pick);
  expect(states.count).toBe(known.size);
  expect(states.count).toBeGreaterThan(2_048);
});

test('facts stay with the arrangement they were written for', () => {
  const states = createCrateStates({
    grid: openGrid(4),
    crates: [3],
    mark: 0,
    facts: [11, 12],
  });
  const row = addCrateState(states, { parent: 0, index: 0, from: 3, to: 4 }, 1);
  setFact(states, row, 0, 21);
  setFact(states, row, 1, 22);
  expect([0, 1].map((fact) => factOf(states, 0, fact))).toEqual([11, 12]);
  expect([0, 1].map((fact) => factOf(states, row, fact))).toEqual([21, 22]);
  expect(cratesOf(states, 0)).toEqual([3]);
  expect(cratesOf(states, row)).toEqual([4]);
});

test('a moved crate is put back in order whichever way it went', () => {
  const states = createCrateStates({
    grid: openGrid(4),
    crates: [2, 5, 9, 12],
    mark: 0,
    facts: [],
  });
  const moved = (index: number, from: number, to: number) => {
    const row = addCrateState(states, { parent: 0, index, from, to }, 0);
    sortMovedCrate(states, row, index);
    return cratesOf(states, row);
  };
  expect(moved(0, 2, 15)).toEqual([5, 9, 12, 15]);
  expect(moved(3, 12, 0)).toEqual([0, 2, 5, 9]);
  expect(moved(1, 5, 10)).toEqual([2, 9, 10, 12]);
  expect(moved(2, 9, 8)).toEqual([2, 5, 8, 12]);
  expect(cratesOf(states, 0)).toEqual([2, 5, 9, 12]);
});

test('a board larger than the table can index is refused', () => {
  const grid = openGrid(64);
  expect(() =>
    createCrateStates({ grid, crates: [0], mark: 0, facts: [] })
  ).toThrow();
});
