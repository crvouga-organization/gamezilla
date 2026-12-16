import { describe, expect, test } from 'bun:test';
import { CELLS, SHIPS } from '@libs/battleship-shared-ts/battleship-board';
import {
  fleetCells,
  parseFleet,
  shipAt,
} from '@libs/battleship-shared-ts/battleship-fleet';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
import fc from 'fast-check';
import {
  CANONICAL,
  LENGTHS,
  occupancy,
  type Point,
  point,
  setupRules,
  token,
} from './battleship-oracle';

const ROWS_FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';
const accept = setupRules.accept;

function reach(bow: Point, across: boolean, length: number): Point[] {
  return Array.from({ length }, (_, n) => ({
    c: bow.c + (across ? n : 0),
    r: bow.r + (across ? 0 : n),
  }));
}
const onBoard = (p: Point) => p.c >= 0 && p.c < 10 && p.r >= 0 && p.r < 10;
function firstFreeSpot(other: string, used: Set<string>): string | null {
  const length = present(LENGTHS[other], 'LENGTHS[other]');
  for (let r = 0; r < 10; r++)
    for (let c = 0; c < 10; c++) {
      const run = reach({ c, r }, true, length);
      if (!run.every(onBoard)) continue;
      const cells = run.map(token);
      if (cells.some((cell) => used.has(cell))) continue;
      for (const cell of cells) used.add(cell);
      return `${other}@${token({ c, r })}h`;
    }
  return null;
}
function fleetAround(ship: string, entry: string, taken: Point[]): string {
  const used = new Set(taken.filter(onBoard).map(token));
  const entries = new Map([[ship, entry]]);
  for (const other of CANONICAL.filter((id) => id !== ship)) {
    const spot = firstFreeSpot(other, used);
    if (spot !== null) entries.set(other, spot);
  }
  return `fleet:${CANONICAL.map((id) => entries.get(id)).join(';')}`;
}

function assertFitsOnlyOnBoard(ship: string, bow: string, across: boolean) {
  const cells = reach(
    point(bow),
    across,
    present(LENGTHS[ship], 'LENGTHS[ship]')
  );
  const entry = `${ship}@${bow}${across ? 'h' : 'v'}`;
  const setup = fleetAround(ship, entry, cells);
  const accepted = accept(setup);
  expect(accepted !== null).toBe(cells.every(onBoard));
  if (accepted !== null) expect(accepted).toBe(setup);
}

describe('fleet placement', () => {
  test('every ship fits at every bow and orientation exactly when it stays on the board', () => {
    for (const ship of CANONICAL)
      for (const bow of CELLS)
        for (const across of [true, false])
          assertFitsOnlyOnBoard(ship, bow, across);
  });
  test('ships hug every corner and edge', () => {
    const corners =
      'fleet:carrier@f1h;battleship@j7v;cruiser@a8v;submarine@e10h;destroyer@a1v';
    expect(accept(corners)).toBe(corners);
    const edges =
      'fleet:carrier@a6v;battleship@j1v;cruiser@d1h;submarine@g10h;destroyer@j6v';
    expect(accept(edges)).toBe(edges);
  });
  test('a ship beyond any edge is refused, one cell back it fits', () => {
    const middle = new Map([
      ['carrier', 'carrier@c3h'],
      ['battleship', 'battleship@c4h'],
      ['cruiser', 'cruiser@c5h'],
      ['submarine', 'submarine@c6h'],
      ['destroyer', 'destroyer@c7h'],
    ]);
    const withShip = (entry: string) =>
      `fleet:${CANONICAL.map((id) =>
        entry.startsWith(`${id}@`) ? entry : middle.get(id)
      ).join(';')}`;
    for (const [beyond, inside] of [
      ['carrier@g1h', 'carrier@f1h'],
      ['carrier@a7v', 'carrier@a6v'],
      ['destroyer@j1h', 'destroyer@i1h'],
      ['destroyer@a10v', 'destroyer@a9v'],
      ['battleship@j8v', 'battleship@j7v'],
      ['cruiser@i10h', 'cruiser@h10h'],
      ['cruiser@k1h', 'cruiser@h1h'],
      ['cruiser@a0h', 'cruiser@a1h'],
      ['cruiser@a11h', 'cruiser@a10h'],
    ] as const) {
      expect(accept(withShip(beyond))).toBeNull();
      expect(accept(withShip(inside))).toBe(withShip(inside));
    }
  });
});

describe('fleet placement', () => {
  test('overlapping ships are refused, touching ones are not', () => {
    expect(
      accept(
        'fleet:carrier@a1h;battleship@c1v;cruiser@a5h;submarine@a7h;destroyer@a9h'
      )
    ).toBeNull();
    expect(
      accept(
        'fleet:carrier@a1h;battleship@a1v;cruiser@a5h;submarine@a7h;destroyer@a9h'
      )
    ).toBeNull();
    const stacked =
      'fleet:carrier@a1h;battleship@a2h;cruiser@a3h;submarine@a4h;destroyer@a5h';
    expect(accept(stacked)).toBe(stacked);
    const diagonal =
      'fleet:carrier@a1h;battleship@f2h;cruiser@j3v;submarine@g6h;destroyer@e7v';
    expect(accept(diagonal)).toBe(diagonal);
  });
  test('a fleet missing, repeating or inventing a ship is refused', () => {
    for (const setup of [
      'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h',
      'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;cruiser@a7h;destroyer@a9h',
      'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h;destroyer@a10h',
      'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;patrol@a9h',
      'fleet:carrier@a1h;carrier@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h',
    ])
      expect(accept(setup)).toBeNull();
  });
  test('anything but the exact spelling is refused', () => {
    for (const setup of [
      '',
      'fleet:',
      `${ROWS_FLEET};`,
      ` ${ROWS_FLEET}`,
      `${ROWS_FLEET} `,
      ROWS_FLEET.replace(';', '; '),
      ROWS_FLEET.toUpperCase(),
      ROWS_FLEET.replace('a1h', 'A1h'),
      ROWS_FLEET.replace('a1h', 'a1d'),
      ROWS_FLEET.replace('a1h', 'a01h'),
      ROWS_FLEET.replace('fleet:', 'fleet;'),
      ROWS_FLEET.replace('fleet:', ''),
      `${ROWS_FLEET}${'x'.repeat(200)}`,
      'x'.repeat(201),
    ])
      expect(accept(setup)).toBeNull();
  });
});

describe('fleet placement', () => {
  test('the fleet is stored in canonical ship order', () => {
    expect(
      accept(
        'fleet:destroyer@a9h;submarine@a7h;cruiser@a5h;battleship@a3h;carrier@a1h'
      )
    ).toBe(ROWS_FLEET);
  });
  test('a parsed fleet names each ship with its cells from the bow', () => {
    const fleet = present(
      parseFleet(
        'fleet:carrier@a1v;battleship@c3h;cruiser@j8v;submarine@e10h;destroyer@i1h'
      ),
      "parseFleet( 'fleet:carrier@a1v;battleship@c3h;cruiser@j8v;submarine@e10h;destroy"
    );
    expect(fleet.map((ship) => [ship.ship, ship.cells])).toEqual([
      ['carrier', ['a1', 'a2', 'a3', 'a4', 'a5']],
      ['battleship', ['c3', 'd3', 'e3', 'f3']],
      ['cruiser', ['j8', 'j9', 'j10']],
      ['submarine', ['e10', 'f10', 'g10']],
      ['destroyer', ['i1', 'j1']],
    ]);
    expect(fleetCells(fleet)).toHaveLength(17);
    expect(shipAt(fleet, 'f3')?.ship).toBe('battleship');
    expect(shipAt(fleet, 'b1')).toBeNull();
    expect(SHIPS.map((ship): unknown => [ship.id, ship.length])).toEqual(
      Object.entries(LENGTHS)
    );
  });
});

function countTouchingPairs(owner: ReadonlyMap<string, string>): number {
  const pairs = new Set<string>();
  for (const [cell, ship] of owner) {
    const col = cell.charCodeAt(0) - 97;
    const row = Number(cell.slice(1));
    for (const [dc, dr] of [
      [1, 0],
      [0, 1],
    ] as const) {
      const near = `${String.fromCharCode(97 + col + dc)}${row + dr}`;
      const other = owner.get(near);
      if (other && other !== ship) {
        pairs.add(ship < other ? `${ship}:${other}` : `${other}:${ship}`);
      }
    }
  }
  return pairs.size;
}

function fleetClusteringMetrics(setup: string): {
  readonly touchPairs: number;
  readonly centerCells: number;
} {
  const fleet = present(parseFleet(setup), 'parseFleet');
  const owner = new Map<string, string>();
  let centerCells = 0;
  for (const ship of fleet) {
    for (const cell of ship.cells) {
      owner.set(cell, ship.ship);
      const row = Number(cell.slice(1));
      if (row >= 4 && row <= 7) centerCells += 1;
    }
  }
  return { touchPairs: countTouchingPairs(owner), centerCells };
}

function assertRandomFleetIsLegal(seed: number): void {
  const setup = setupRules.random(createSeededRng(seed).random);
  expect(accept(setup)).toBe(setup);
  const cells = occupancy(setup);
  expect(cells.size).toBe(17);
  expect([...cells.keys()].every((cell) => CELLS.includes(cell))).toBe(true);
}

describe('random fleets', () => {
  test('every drawn fleet is legal and covers 17 distinct cells', () =>
    assertProperty(
      'random fleets are legal',
      fc.property(fc.integer(), assertRandomFleetIsLegal),
      { numRuns: 300 }
    ));
  test('extreme draws still give a legal fleet', () => {
    for (const draw of [0, 0.5, 0.999_999_9, 1, -1, Number.NaN]) {
      const setup = setupRules.random(() => draw);
      expect(accept(setup)).toBe(setup);
    }
  });
  test('anti-clustering spreads ships across rows and avoids heavy touching clusters', () => {
    let totalTouchPairs = 0;
    let totalCenterCells = 0;
    const runs = 120;
    for (let seed = 0; seed < runs; seed++) {
      const setup = setupRules.random(
        createSeededRng(`cluster-${seed}`).random
      );
      const metrics = fleetClusteringMetrics(setup);
      totalTouchPairs += metrics.touchPairs;
      totalCenterCells += metrics.centerCells;
    }
    expect(totalTouchPairs / runs).toBeLessThan(1.5);
    const centerRatio = totalCenterCells / (runs * 17);
    expect(centerRatio).toBeGreaterThan(0.15);
    expect(centerRatio).toBeLessThan(0.55);
  });
});
