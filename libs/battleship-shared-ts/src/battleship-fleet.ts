import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  ALL_CELLS,
  type BoardSpec,
  CLASSIC,
  cellCoordinates,
  isShipId,
  offsetCell,
  type ShipId,
  setupBoard,
  shipLength,
} from './battleship-board';
import {
  fleetHasTouchingShips,
  isNoTouchPosition,
  shipHalo,
} from './battleship-spacing';

export const FLEET_PREFIX = 'fleet:';
const MAX_SETUP_LENGTH = 200;
const ENTRY_PATTERN = /^([a-z]+)@([a-l](?:1[0-2]|[1-9]))([hv])$/;
export type Orientation = 'h' | 'v';
export const ORIENTATIONS: readonly Orientation[] = ['h', 'v'];
export type PlacedShip = {
  readonly ship: ShipId;
  readonly length: number;
  readonly bow: string;
  readonly orientation: Orientation;
  readonly cells: readonly string[];
};
export type Fleet = readonly PlacedShip[];
export type Placement = {
  readonly bow: string;
  readonly orientation: Orientation;
};

export function placementCells(
  placement: Placement,
  length: number
): readonly string[] | null {
  const delta =
    placement.orientation === 'h' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
  const cells: string[] = [];
  for (let step = 0; step < length; step++) {
    const cell = offsetCell(placement.bow, delta, step);
    if (cell === null) return null;
    cells.push(cell);
  }
  return cells;
}
function buildPlacements(
  length: number,
  size: number
): readonly (Placement & { readonly cells: readonly string[] })[] {
  return ALL_CELLS.flatMap((bow) =>
    ORIENTATIONS.flatMap((orientation) => {
      if (length === 1 && orientation === 'v') return [];
      const cells = placementCells({ bow, orientation }, length);
      return cells === null ||
        !cells.every((cell) => {
          const at = cellCoordinates(cell);
          return at && at.column < size && at.row < size;
        })
        ? []
        : [{ bow, orientation, cells }];
    })
  );
}
const FLEET_PLACEMENTS = new Map<string, ReturnType<typeof buildPlacements>>();
export function allPlacements(length: number, size = 10) {
  const key = size + ':' + length;
  const known = FLEET_PLACEMENTS.get(key);
  if (known) return known;
  const placements = buildPlacements(length, size);
  FLEET_PLACEMENTS.set(key, placements);
  return placements;
}
function isOrientation(value: string | undefined): value is Orientation {
  return value === 'h' || value === 'v';
}
function parseEntry(entry: string): PlacedShip | null {
  const match = ENTRY_PATTERN.exec(entry);
  const ship = match?.[1];
  const orientation = match?.[3];
  if (
    match === null ||
    ship === undefined ||
    !isShipId(ship) ||
    !isOrientation(orientation)
  )
    return null;
  const length = shipLength(ship);
  const placement = {
    bow: present(match[2], 'match[2]'),
    orientation,
  };
  const cells = placementCells(placement, length);
  return cells === null ? null : { ship, length, ...placement, cells };
}
function isCompleteFleet(
  ships: readonly PlacedShip[],
  board: BoardSpec
): boolean {
  if (
    ships.some(
      (s) =>
        !board.ships.some((h) => h.id === s.ship) ||
        !s.cells.every(board.contains)
    )
  )
    return false;
  if (new Set(ships.map((ship) => ship.ship)).size !== board.ships.length)
    return false;
  const cells = ships.flatMap((ship) => ship.cells);
  return new Set(cells).size === cells.length;
}
const PARSED_FLEETS = new Map<string, Fleet>();
const MAX_PARSED_FLEETS = 64;

export function parseFleet(setup: string, board = CLASSIC): Fleet | null {
  const key = board.key + ':' + setup;
  const cached = PARSED_FLEETS.get(key);
  if (cached !== undefined) return cached;
  if (setup.length > MAX_SETUP_LENGTH || !setup.startsWith(FLEET_PREFIX))
    return null;
  const entries = setup.slice(FLEET_PREFIX.length).split(';');
  if (entries.length !== board.ships.length) return null;
  const ships: PlacedShip[] = [];
  for (const entry of entries) {
    const ship = parseEntry(entry);
    if (ship === null) return null;
    ships.push(ship);
  }
  if (!isCompleteFleet(ships, board)) return null;
  const canonical = Object.freeze(
    board.ships.map(({ id }) =>
      present(
        ships.find((ship) => ship.ship === id),
        'ships.find((ship) => ship.ship === id)'
      )
    )
  );
  if (PARSED_FLEETS.size === MAX_PARSED_FLEETS) {
    PARSED_FLEETS.delete(
      present(
        PARSED_FLEETS.keys().next().value,
        'PARSED_FLEETS.keys().next().value'
      )
    );
  }
  PARSED_FLEETS.set(key, canonical);
  return canonical;
}
export function encodeFleet(fleet: Fleet): string {
  return (
    FLEET_PREFIX +
    fleet.map((ship) => `${ship.ship}@${ship.bow}${ship.orientation}`).join(';')
  );
}
export function acceptFleet(setup: string, position?: string): string | null {
  const fleet = parseFleet(setup, setupBoard(position));
  if (fleet === null) return null;
  if (isNoTouchPosition(position) && fleetHasTouchingShips(fleet)) return null;
  return encodeFleet(fleet);
}
export function fleetCells(fleet: Fleet): readonly string[] {
  return fleet.flatMap((ship) => ship.cells);
}
export function shipAt(fleet: Fleet, cell: string): PlacedShip | null {
  return fleet.find((ship) => ship.cells.includes(cell)) ?? null;
}
export function drawIndex(random: () => number, count: number): number {
  const value = random();
  if (!(value > 0)) return 0;
  return Math.min(count - 1, Math.floor(value * count));
}
function tryRandomFleet(
  random: () => number,
  noTouch: boolean,
  board: BoardSpec
): Fleet | null {
  const occupied = new Set<string>();
  const fleet: PlacedShip[] = [];
  for (const { id, length } of board.ships) {
    const open = allPlacements(length, board.size).filter((placement) =>
      placement.cells.every((cell) => !occupied.has(cell))
    );
    if (open.length === 0) return null;
    const chosen = present(
      open[drawIndex(random, open.length)],
      'open[drawIndex(random, open.length)]'
    );
    for (const cell of chosen.cells) occupied.add(cell);
    if (noTouch) {
      for (const cell of shipHalo(chosen.cells)) occupied.add(cell);
    }
    fleet.push({ ship: id, length, ...chosen });
  }
  return fleet;
}
export function randomFleet(random: () => number, position?: string): string {
  const noTouch = isNoTouchPosition(position);
  const attempts = noTouch ? 32 : 1;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const fleet = tryRandomFleet(random, noTouch, setupBoard(position));
    if (fleet !== null) return encodeFleet(fleet);
  }
  return fallbackFleet(setupBoard(position));
}

export function fallbackFleet(board: BoardSpec) {
  const bows: Record<ShipId, string> = {
    carrier: 'a1',
    battleship: 'a3',
    cruiser: 'f3',
    submarine: 'a5',
    destroyer: 'g1',
    escort: 'e5',
    frigate: 'a7',
    patrol: 'h5',
    scout: 'd7',
    cutter: 'f7',
    launch: 'h7',
  };
  return (
    FLEET_PREFIX +
    board.ships.map(({ id }) => id + '@' + bows[id] + 'h').join(';')
  );
}
