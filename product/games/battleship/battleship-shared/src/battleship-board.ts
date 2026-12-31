import { present } from '@platform/assert-shared/present';
import { ALL_CELLS, cellCoordinates } from './battleship-grid';

const classicHulls = [
  { id: 'carrier', length: 5 },
  { id: 'battleship', length: 4 },
  { id: 'cruiser', length: 3 },
  { id: 'submarine', length: 3 },
  { id: 'destroyer', length: 2 },
] as const;
const hulls = [
  ...classicHulls,
  { id: 'escort', length: 2 },
  { id: 'frigate', length: 2 },
  { id: 'patrol', length: 1 },
  { id: 'scout', length: 1 },
  { id: 'cutter', length: 1 },
  { id: 'launch', length: 1 },
] as const;
export type ShipId = (typeof hulls)[number]['id'];
export type Ship = { readonly id: ShipId; readonly length: number };
export const HULLS: readonly Ship[] = hulls;
export const SHIP_IDS = Object.freeze(classicHulls.map(({ id }) => id));

const SHIP_LENGTH = new Map<ShipId, number>(
  HULLS.map((ship): [ShipId, number] => [ship.id, ship.length])
);
export function shipLength(id: ShipId): number {
  return present(SHIP_LENGTH.get(id), 'SHIP_LENGTH.get(id)');
}
export function isShipId(value: string): value is ShipId {
  return HULLS.some(({ id }) => id === value);
}

export const PRESETS = {
  classic: '10.54332',
  quick: '8.432',
  russian: '10.4332221111',
  armada: '12.543322211',
} as const;
const fleetMarks = {
  [PRESETS.quick]: 'M6 9h14v4H6zM12 17h9v4h-9z',
  [PRESETS.classic]: 'M6 6h4v15H6zM14 9h12v4H14zM15 17h8v4h-8z',
  [PRESETS.russian]:
    'M6 6h9v4H6zM19 6h6v4h-6zM7 14h4v7H7zM15 14h4v4h-4zM23 14h4v7h-4z',
  [PRESETS.armada]: 'M5 6h22v4H5zM5 14h14v4H5zM23 14h4v7h-4z',
  custom: 'M7 21l1-6L19 4l5 5-11 11zM21 3l2-2 5 5-2 2z',
};
export function fleetArt(value: keyof typeof fleetMarks) {
  return {
    lines: 'M5 25q3-3 6 0t6 0t6 0t5 0',
    accent: fleetMarks[value],
  };
}
const profiles = new Map<string, BoardSpec>();
export type BoardSpec = {
  readonly key: string;
  readonly size: number;
  readonly cells: readonly string[];
  readonly ships: readonly Ship[];
  readonly total: number;
  readonly contains: (cell: string) => boolean;
};
export function parseBoard(key: string): BoardSpec | null {
  const known = profiles.get(key);
  if (known) return known;
  const match = /^(8|10|12)\.(5?4?3{0,2}2{0,3}1{0,4})$/.exec(key);
  const digits = match?.[2];
  if (!match || !digits) return null;
  const size = Number(match[1]);
  const cells = ALL_CELLS.filter((cell) => {
    const at = cellCoordinates(cell);
    return at && at.row < size && at.column < size;
  });
  const set = new Set(cells);
  const ships = HULLS.filter(
    ({ length }, i) =>
      HULLS.slice(0, i).filter((s) => s.length === length).length <
      digits.split(String(length)).length - 1
  );
  const board = {
    key,
    size,
    cells,
    ships,
    total: ships.reduce((sum, ship) => sum + ship.length, 0),
    contains: (cell: string) => set.has(cell),
  };
  profiles.set(key, board);
  return board;
}
export const CLASSIC = present(parseBoard(PRESETS.classic), 'classic board');
export function boardFor(mode?: string): BoardSpec {
  if (!mode?.includes('!')) return CLASSIC;
  return present(
    parseBoard(mode.slice(0, mode.indexOf('!'))),
    'configured board'
  );
}
export function resizedBoard(
  board: BoardSpec,
  choice: string
): BoardSpec | null {
  const [name, amount] = choice.split('=');
  if (/^size=(8|10|12)$/.test(choice))
    return parseBoard(
      amount + '.' + board.ships.map((ship) => ship.length).join('')
    );
  if (!/^hull[1-5]=[0-4]$/.test(choice)) return null;
  const length = Number(name?.at(-1));
  const lengths = board.ships
    .map((ship) => ship.length)
    .filter((n) => n !== length);
  for (let i = 0; i < Number(amount); i++) lengths.push(length);
  return parseBoard(board.size + '.' + lengths.sort((a, b) => b - a).join(''));
}
