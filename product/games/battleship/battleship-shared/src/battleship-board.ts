import { present } from '@platform/assert-shared/present';

const BOARD_SIZE = 10;
const COLUMN_LETTERS = 'abcdefghijkl';
export const SHIP_IDS = [
  'carrier',
  'battleship',
  'cruiser',
  'submarine',
  'destroyer',
] as const;
export const ALL_IDS = [
  ...SHIP_IDS,
  'escort',
  'frigate',
  'patrol',
  'scout',
  'cutter',
  'launch',
] as const;
export type ShipId = (typeof ALL_IDS)[number];
export type Ship = { readonly id: ShipId; readonly length: number };
export const SHIPS: readonly Ship[] = [
  { id: 'carrier', length: 5 },
  { id: 'battleship', length: 4 },
  { id: 'cruiser', length: 3 },
  { id: 'submarine', length: 3 },
  { id: 'destroyer', length: 2 },
];
export const HULLS: readonly Ship[] = [
  ...SHIPS,
  { id: 'escort', length: 2 },
  { id: 'frigate', length: 2 },
  { id: 'patrol', length: 1 },
  { id: 'scout', length: 1 },
  { id: 'cutter', length: 1 },
  { id: 'launch', length: 1 },
];
export const FLEET_CELL_COUNT = 17;

function cellAt(column: number, row: number): string {
  return `${COLUMN_LETTERS[column]}${row + 1}`;
}
export const CELLS: readonly string[] = Array.from(
  { length: BOARD_SIZE * BOARD_SIZE },
  (_, index) => cellAt(index % BOARD_SIZE, Math.floor(index / BOARD_SIZE))
);
export type CellCoordinates = { readonly column: number; readonly row: number };
export const MAX_SIZE = 12;
export const ALL_CELLS = Array.from({ length: MAX_SIZE * MAX_SIZE }, (_, i) =>
  cellAt(i % MAX_SIZE, Math.floor(i / MAX_SIZE))
);
const CELL_COORDS = new Map<string, CellCoordinates>(
  ALL_CELLS.map((cell, index): [string, CellCoordinates] => [
    cell,
    Object.freeze({
      column: index % MAX_SIZE,
      row: Math.floor(index / MAX_SIZE),
    }),
  ])
);
const SHIP_LENGTH = new Map<ShipId, number>(
  HULLS.map((ship): [ShipId, number] => [ship.id, ship.length])
);
export function cellCoordinates(cell: string): CellCoordinates | null {
  return CELL_COORDS.get(cell) ?? null;
}
export function isCell(cell: string): boolean {
  return CELL_COORDS.has(cell);
}
export function cellLabel(cell: string): string {
  return cell.toUpperCase();
}
export function offsetCell(
  cell: string,
  delta: { readonly dc: number; readonly dr: number },
  steps = 1,
  size = MAX_SIZE
): string | null {
  const at = CELL_COORDS.get(cell);
  if (at === undefined) return null;
  const column = at.column + delta.dc * steps;
  const row = at.row + delta.dr * steps;
  return column >= 0 && column < size && row >= 0 && row < size
    ? (ALL_CELLS[row * MAX_SIZE + column] ?? null)
    : null;
}
export const ORTHOGONAL = [
  { dc: 1, dr: 0 },
  { dc: -1, dr: 0 },
  { dc: 0, dr: 1 },
  { dc: 0, dr: -1 },
] as const;
export function orthogonalNeighbours(cell: string): readonly string[] {
  return ORTHOGONAL.map((delta) => offsetCell(cell, delta)).filter(
    (next): next is string => next !== null
  );
}
export function shipLength(id: ShipId): number {
  return present(SHIP_LENGTH.get(id), 'SHIP_LENGTH.get(id)');
}
const SHIP_ID_NAMES: readonly string[] = ALL_IDS;
export function isShipId(value: string): value is ShipId {
  return SHIP_ID_NAMES.includes(value);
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
export function setupBoard(position?: string): BoardSpec {
  return position?.startsWith('bs:4:')
    ? boardFor(position.split(':')[2])
    : CLASSIC;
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
