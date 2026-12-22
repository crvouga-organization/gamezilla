import { expect, test } from 'bun:test';
import {
  type CrateGrid,
  crateGridOf,
  createCrateWalk,
  freezesCrate,
  goalsWithinReach,
  nearestGoalDistances,
  stepsTo,
  UNREACHABLE,
  walkFrom,
} from '../src/sokoban-grid';

const SQUARES: Readonly<Record<string, string>> = {
  '#': 'wall',
  '.': 'goal',
  '*': 'goal',
  '~': 'outside',
};

function gridOf(...rows: readonly string[]): CrateGrid {
  return crateGridOf({
    width: rows[0]?.length ?? 0,
    height: rows.length,
    squares: [...rows.join('')].map((glyph) => SQUARES[glyph] ?? 'floor'),
  });
}

function cratesOn(...rows: readonly string[]): Uint8Array {
  return Uint8Array.from([...rows.join(''), ' '], (glyph) =>
    '$*'.includes(glyph) ? 1 : 0
  );
}

function frozenCrates(...rows: readonly string[]): number[] {
  const grid = gridOf(...rows);
  const occupied = cratesOn(...rows);
  return [...occupied.keys()].filter(
    (square) => occupied[square] === 1 && freezesCrate(grid, occupied, square)
  );
}

const FAR = UNREACHABLE;

test('a crate is as far from a goal as the pushes it needs, with room to stand behind each', () => {
  const grid = gridOf('#  . .  #');
  expect(grid.goalDistances.map((distances) => [...distances])).toEqual([
    [FAR, FAR, 1, 0, 1, 2, 3, FAR, FAR],
    [FAR, FAR, 3, 2, 1, 0, 1, FAR, FAR],
  ]);
  expect([...nearestGoalDistances(grid)]).toEqual([
    FAR,
    FAR,
    1,
    0,
    1,
    0,
    1,
    FAR,
    FAR,
  ]);
  expect(goalsWithinReach(grid)).toEqual([
    [],
    [],
    [0, 1],
    [0, 1],
    [0, 1],
    [0, 1],
    [0, 1],
    [],
    [],
  ]);
});

test('pushes never cross walls, outside squares or the edge of the board', () => {
  const grid = gridOf('   ~ ', ' .#  ', '     ');
  const [distances] = grid.goalDistances;
  expect([...(distances ?? [])]).toEqual([
    FAR,
    FAR,
    FAR,
    FAR,
    FAR,
    FAR,
    0,
    FAR,
    FAR,
    FAR,
    FAR,
    FAR,
    FAR,
    FAR,
    FAR,
  ]);
  expect(goalsWithinReach(gridOf('   ', '   '))).toEqual(
    Array.from({ length: 6 }, () => [])
  );
});

test('walking counts the fewest steps and names the first square within reach', () => {
  const rows = ['  $  ', '  $  ', '  $  '];
  const grid = gridOf(...rows);
  const occupied = cratesOn(...rows);
  const walk = createCrateWalk(grid);
  expect(walkFrom(walk, grid, occupied, 8)).toBe(3);
  expect([3, 4, 8, 14].map((square) => stepsTo(walk, square))).toEqual([
    1, 2, 0, 2,
  ]);
  expect([0, 7, -1].every((square) => stepsTo(walk, square) < 0)).toBe(true);

  occupied[7] = 0;
  expect(walkFrom(walk, grid, occupied, 8)).toBe(0);
  expect([0, 7, 10].map((square) => stepsTo(walk, square))).toEqual([4, 1, 4]);
  expect(stepsTo(walk, 2)).toBeLessThan(0);
});

test('a block of crates and walls is frozen only while one of its crates is off a goal', () => {
  expect(frozenCrates('     ', ' $$  ', ' $$  ', '     ')).toEqual([
    6, 7, 11, 12,
  ]);
  expect(frozenCrates('     ', ' **  ', ' **  ', '     ')).toEqual([]);
  expect(frozenCrates('     ', ' **  ', ' *$  ', '     ')).toEqual([
    6, 7, 11, 12,
  ]);
  expect(frozenCrates('     ', ' $$  ', '     ')).toEqual([]);
  expect(frozenCrates('#####', '#$$ #', '#   #')).toEqual([6, 7]);
  expect(frozenCrates('####', '# $#', '#  #')).toEqual([6]);
  expect(frozenCrates('####', '# *#', '#  #')).toEqual([]);
});

test('the edge of the board freezes crates as a wall does', () => {
  expect(frozenCrates('$  ', '   ', '  $')).toEqual([0, 8]);
  expect(frozenCrates(' $$ ', '    ', '    ')).toEqual([1, 2]);
  expect(frozenCrates(' $ ', '   ', '   ')).toEqual([]);
});

test('a grid needs a square for every cell', () => {
  expect(() =>
    crateGridOf({ width: 2, height: 2, squares: ['floor'] })
  ).toThrow();
});
