import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  CELLS,
  cellAt,
  cellCoordinates,
  isShipId,
  offsetCell,
  SHIP_IDS,
  SHIPS,
  type ShipId,
  shipLength,
} from './battleship-board';

export const FLEET_PREFIX = 'fleet:';
const MAX_SETUP_LENGTH = 200;
const ENTRY_PATTERN = /^([a-z]+)@([a-j](?:10|[1-9]))([hv])$/;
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
export function allPlacements(
  length: number
): readonly (Placement & { readonly cells: readonly string[] })[] {
  return CELLS.flatMap((bow) =>
    ORIENTATIONS.flatMap((orientation) => {
      const cells = placementCells({ bow, orientation }, length);
      return cells === null ? [] : [{ bow, orientation, cells }];
    })
  );
}
const FLEET_PLACEMENTS = new Map(
  [...new Set(SHIPS.map((ship) => ship.length))].map((length) => [
    length,
    allPlacements(length),
  ])
);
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
function isCompleteFleet(ships: readonly PlacedShip[]): boolean {
  if (new Set(ships.map((ship) => ship.ship)).size !== SHIP_IDS.length)
    return false;
  const cells = ships.flatMap((ship) => ship.cells);
  return new Set(cells).size === cells.length;
}
const PARSED_FLEETS = new Map<string, Fleet>();
const MAX_PARSED_FLEETS = 64;

export function parseFleet(setup: string): Fleet | null {
  const cached = PARSED_FLEETS.get(setup);
  if (cached !== undefined) return cached;
  if (setup.length > MAX_SETUP_LENGTH || !setup.startsWith(FLEET_PREFIX))
    return null;
  const entries = setup.slice(FLEET_PREFIX.length).split(';');
  if (entries.length !== SHIP_IDS.length) return null;
  const ships: PlacedShip[] = [];
  for (const entry of entries) {
    const ship = parseEntry(entry);
    if (ship === null) return null;
    ships.push(ship);
  }
  if (!isCompleteFleet(ships)) return null;
  const canonical = Object.freeze(
    SHIP_IDS.map((id) =>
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
  PARSED_FLEETS.set(setup, canonical);
  return canonical;
}
export function encodeFleet(fleet: Fleet): string {
  return (
    FLEET_PREFIX +
    fleet.map((ship) => `${ship.ship}@${ship.bow}${ship.orientation}`).join(';')
  );
}
export function acceptFleet(setup: string): string | null {
  const fleet = parseFleet(setup);
  return fleet === null ? null : encodeFleet(fleet);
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

type FleetSpreadState = {
  readonly occupied: Set<string>;
  readonly orthogonalHalo: Set<string>;
  readonly halo: Set<string>;
  readonly rowLoad: number[];
  readonly colLoad: number[];
};

const HALO_OFFSETS = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [0, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const;

function addCellHalos(state: FleetSpreadState, cell: string): void {
  const at = cellCoordinates(cell);
  if (at === null) return;
  state.rowLoad[at.row] = (state.rowLoad[at.row] ?? 0) + 1;
  state.colLoad[at.column] = (state.colLoad[at.column] ?? 0) + 1;
  for (const [dc, dr] of HALO_OFFSETS) {
    const col = at.column + dc;
    const row = at.row + dr;
    if (col < 0 || col > 9 || row < 0 || row > 9) continue;
    const near = cellAt(col, row);
    state.halo.add(near);
    if (Math.abs(dc) + Math.abs(dr) <= 1) state.orthogonalHalo.add(near);
  }
}

function placementWeight(
  cells: readonly string[],
  state: FleetSpreadState
): number {
  let diag = 0;
  let stack = 0;
  let center = 0;
  for (const cell of cells) {
    if (state.halo.has(cell)) diag += 1;
    const at = cellCoordinates(cell);
    if (at === null) continue;
    stack += (state.rowLoad[at.row] ?? 0) + (state.colLoad[at.column] ?? 0);
    if (at.row >= 3 && at.row <= 6) center += 1;
    if (at.column >= 3 && at.column <= 6) center += 1;
  }
  const avgStack = stack / cells.length;
  const centerRatio = center / (2 * cells.length);
  return 0.25 ** diag / ((1 + avgStack) ** 2 * (0.4 + 1.8 * centerRatio));
}

function drawWeightedIndex(
  random: () => number,
  weights: readonly number[]
): number {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const value = random();
  if (!(total > 0) || !(value > 0)) return 0;
  const roll = Math.min(0.999_999_999, value) * total;
  let acc = 0;
  for (let index = 0; index < weights.length; index += 1) {
    acc += weights[index] ?? 0;
    if (roll < acc) return index;
  }
  return weights.length - 1;
}

export function randomFleet(random: () => number): string {
  const state: FleetSpreadState = {
    occupied: new Set<string>(),
    orthogonalHalo: new Set<string>(),
    halo: new Set<string>(),
    rowLoad: new Array<number>(10).fill(0),
    colLoad: new Array<number>(10).fill(0),
  };
  const fleet: PlacedShip[] = [];
  for (const { id, length } of SHIPS) {
    const open = present(
      FLEET_PLACEMENTS.get(length),
      'FLEET_PLACEMENTS.get(length)'
    ).filter((placement) =>
      placement.cells.every((cell) => !state.occupied.has(cell))
    );
    if (open.length === 0) throw new Error(`No placement left for ${id}`);
    const separated = open.filter((placement) =>
      placement.cells.every((cell) => !state.orthogonalHalo.has(cell))
    );
    const pool = separated.length > 0 ? separated : open;
    const weights = pool.map((p) => placementWeight(p.cells, state));
    const chosen = present(
      pool[drawWeightedIndex(random, weights)],
      'pool[drawWeightedIndex(random, weights)]'
    );
    for (const cell of chosen.cells) {
      state.occupied.add(cell);
      addCellHalos(state, cell);
    }
    fleet.push({ ship: id, length, ...chosen });
  }
  return encodeFleet(fleet);
}
