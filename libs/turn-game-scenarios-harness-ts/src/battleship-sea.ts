import { present } from '@pkgs/assert-root-shared-ts/present';
import { columnOf, numbersBelow, rowOf } from './counting';
import type { Verdict } from './referee';

export type Side = 'white' | 'black';
export type Ship = { readonly name: string; readonly cells: readonly string[] };
export type Mark = 'miss' | 'hit' | 'sunk';

const COLUMNS = 'abcdefghijkl';
const LENGTHS: Readonly<Record<string, number>> = {
  carrier: 5,
  battleship: 4,
  cruiser: 3,
  submarine: 3,
  destroyer: 2,
  escort: 2,
  frigate: 2,
  patrol: 1,
  scout: 1,
  cutter: 1,
  launch: 1,
};
export const POWERS = ['row', 'column', 'pulse', 'radar'] as const;
const SHAPES: Readonly<Record<string, readonly (readonly [number, number])[]>> =
  {
    row: [
      [-1, 0],
      [1, 0],
    ],
    column: [
      [0, -1],
      [0, 1],
    ],
    pulse: [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ],
  };

export type WarRules = {
  readonly size: number;
  readonly turns: 'alternate' | 'streak' | 'salvo';
  readonly powers: 'off' | 'one of each' | 'earned';
  readonly gap: boolean;
};

export type Attack = {
  readonly marks: ReadonlyMap<string, Mark>;
  readonly water: ReadonlySet<string>;
  readonly powers: readonly string[];
  readonly drop: string | null;
};

export type Sea = {
  readonly rules: WarRules;
  readonly fleets: Readonly<Record<Side, readonly Ship[]>>;
  readonly attacks: Readonly<Record<Side, Attack>>;
  readonly turn: Side;
  readonly verdict: Verdict;
  readonly fault: string;
};

export function rival(side: Side): Side {
  return side === 'white' ? 'black' : 'white';
}

function place(cell: string): readonly [number, number] {
  return [COLUMNS.indexOf(cell.charAt(0)), Number(cell.slice(1)) - 1];
}

function named(column: number, row: number): string {
  return `${COLUMNS.charAt(column)}${String(row + 1)}`;
}

export function cellsOf(size: number): readonly string[] {
  return numbersBelow(size * size).map((cell) =>
    named(columnOf(cell, size), rowOf(cell, size))
  );
}

function around(cell: string, size: number): readonly string[] {
  const [column, row] = place(cell);
  return cellsOf(size).filter((other) => {
    const [across, down] = place(other);
    return (
      other !== cell &&
      Math.abs(across - column) <= 1 &&
      Math.abs(down - row) <= 1
    );
  });
}

export function warRules(position: string): WarRules {
  const [, version, mode = ''] = position.split(':');
  const [board, base] = mode.includes('!') ? mode.split('!') : ['10', mode];
  const words = version === '1' ? [] : (base ?? '').split('-');
  const any = (...wanted: readonly string[]): boolean =>
    wanted.some((word) => words.includes(word));
  return {
    size: Number.parseInt(present(board, 'a board size'), 10),
    turns: any('salvo')
      ? 'salvo'
      : any('streak', 'combo')
        ? 'streak'
        : 'alternate',
    powers: any('drops')
      ? 'earned'
      : any('arcade', 'combo')
        ? 'one of each'
        : 'off',
    gap: any('notouch'),
  };
}

export function fleetIn(setup: string): readonly Ship[] {
  return setup
    .slice(setup.indexOf(':') + 1)
    .split(';')
    .map((entry) => {
      const [name = '', where = ''] = entry.split('@');
      const [column, row] = place(where.slice(0, -1));
      const down = where.endsWith('v');
      return {
        name,
        cells: numbersBelow(LENGTHS[name] ?? 0).map((step) =>
          named(column + (down ? 0 : step), row + (down ? step : 0))
        ),
      };
    });
}

export function placedFairly(fleet: readonly Ship[], rules: WarRules): boolean {
  const board = cellsOf(rules.size);
  const cells = fleet.flatMap((ship) => ship.cells);
  return (
    cells.every((cell) => board.includes(cell)) &&
    new Set(cells).size === cells.length &&
    (!rules.gap ||
      fleet.every((ship) =>
        ship.cells.every((cell) =>
          around(cell, rules.size).every(
            (near) => ship.cells.includes(near) || !cells.includes(near)
          )
        )
      ))
  );
}

export function openCells({ rules, attacks, turn }: Sea): readonly string[] {
  const { marks, water } = attacks[turn];
  return cellsOf(rules.size).filter(
    (cell) => !marks.has(cell) && !water.has(cell)
  );
}

function afloat({ fleets, attacks }: Sea, side: Side): number {
  const { marks } = attacks[rival(side)];
  return fleets[side].filter(({ cells }) =>
    cells.some((cell) => !marks.has(cell))
  ).length;
}

export function shotsInSalvo(sea: Sea): number {
  return Math.min(afloat(sea, sea.turn), openCells(sea).length);
}

type Order = {
  readonly round: string;
  readonly cells: readonly string[];
};

const NO_ORDER: Order = { round: 'none', cells: [] };

function orderIn(proposal: string): Order {
  const [round = '', cells, ...more] = proposal.split('/');
  if (more.length > 0 || round === 'single') return NO_ORDER;
  return cells === undefined
    ? { round: 'single', cells: [round] }
    : { round, cells: cells.split('+') };
}

export function follows(sea: Sea, proposal: string): boolean {
  const { round, cells } = orderIn(proposal);
  const open = openCells(sea);
  if (sea.verdict.winner !== null || new Set(cells).size !== cells.length)
    return false;
  if (!cells.every((cell) => open.includes(cell))) return false;
  const salvo = sea.rules.turns === 'salvo';
  if (round === 'salvo') return salvo && cells.length === shotsInSalvo(sea);
  if (cells.length !== 1) return false;
  if (round === 'single') return !salvo || shotsInSalvo(sea) === 1;
  return sea.attacks[sea.turn].powers.includes(round);
}

function targets(sea: Sea, { round, cells }: Order): readonly string[] {
  const shape = SHAPES[round];
  const [center = ''] = cells;
  if (shape === undefined) return cells;
  const [column, row] = place(center);
  const open = openCells(sea);
  return [
    center,
    ...shape
      .map(([right, down]) => named(column + right, row + down))
      .filter((cell) => open.includes(cell)),
  ];
}

type Firing = Pick<Attack, 'marks' | 'water'> & { readonly hit: boolean };

function fire(sea: Sea, firing: Firing, cell: string): Firing {
  const { rules, fleets, turn } = sea;
  const fleet = fleets[rival(turn)];
  if (allHit(fleet, firing.marks)) return firing;
  const ship = fleet.find(({ cells }) => cells.includes(cell));
  if (ship === undefined)
    return { ...firing, marks: new Map([...firing.marks, [cell, 'miss']]) };
  const sunk = ship.cells.every((at) => at === cell || firing.marks.has(at));
  const cleared =
    sunk && rules.gap ? ship.cells.flatMap((at) => around(at, rules.size)) : [];
  return {
    hit: true,
    marks: new Map([...firing.marks, [cell, sunk ? 'sunk' : 'hit']]),
    water: new Set([...firing.water, ...cleared]),
  };
}

function allHit(
  fleet: readonly Ship[],
  marks: ReadonlyMap<string, Mark>
): boolean {
  return fleet.every(({ cells }) => cells.every((cell) => marks.has(cell)));
}

function radarWater(sea: Sea, { round, cells }: Order): readonly string[] {
  const [center = ''] = cells;
  if (round !== 'radar') return [];
  const area = [center, ...around(center, sea.rules.size)];
  const ships = sea.fleets[rival(sea.turn)].flatMap((ship) => ship.cells);
  return area.some((cell) => ships.includes(cell)) ? [] : area;
}

export function attacked(
  sea: Sea,
  proposal: string
): { readonly sea: Sea; readonly attack: Attack; readonly next: Side } {
  const order = orderIn(proposal);
  const { attacks, turn, rules, fleets } = sea;
  const before = attacks[turn];
  const shot = targets(sea, order).reduce<Firing>(
    (firing, cell) => fire(sea, firing, cell),
    {
      hit: false,
      marks: before.marks,
      water: new Set([...before.water, ...radarWater(sea, order)]),
    }
  );
  const won = allHit(fleets[rival(turn)], shot.marks);
  const again = rules.turns === 'streak' && shot.hit && !won;
  const attack: Attack = {
    ...before,
    marks: shot.marks,
    water: shot.water,
    powers: before.powers.filter((power) => power !== order.round),
  };
  const next = again ? turn : rival(turn);
  return {
    attack,
    next,
    sea: {
      ...sea,
      attacks: { ...attacks, [turn]: attack },
      turn: next,
      verdict: won ? { winner: turn, reason: 'fleet sunk' } : sea.verdict,
    },
  };
}
