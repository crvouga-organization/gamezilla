import {
  boardFor,
  type ShipId,
} from '@product/battleship-shared/battleship-board';
import type {
  Fleet,
  PlacedShip,
} from '@product/battleship-shared/battleship-fleet';
import { sunkShipCells } from '@product/battleship-shared/battleship-intel';
import type { Shot } from '@product/battleship-shared/battleship-position';
import type { FleetRosterShip } from '@platform/battleship-board-client/encounter';
import type { Boundary, Vessel } from '@platform/battleship-board-client/waters';
import { shipName } from './battleship-copy';
import type { Draft, PlacementPreview } from './battleship-draft';

export function hullEdges(
  cells: readonly string[],
  cell: string
): readonly Boundary[] {
  const across = cells[0]?.slice(1) === cells.at(-1)?.slice(1);
  const edges: Boundary[] = across ? ['top', 'bottom'] : ['left', 'right'];
  if (cell === cells[0]) edges.push(across ? 'left' : 'top');
  if (cell === cells.at(-1)) edges.push(across ? 'right' : 'bottom');
  return edges;
}

function parseCellCoords(cell: string): {
  readonly col: number;
  readonly row: number;
} {
  return {
    col: cell.toLowerCase().charCodeAt(0) - 'a'.charCodeAt(0),
    row: Number(cell.slice(1)) - 1,
  };
}

function shipOverlayFromPlaced(
  ship: PlacedShip,
  state: Vessel['state'],
  selected = false
): Vessel {
  const bow = parseCellCoords(ship.bow);
  return {
    ship: ship.ship,
    col: bow.col,
    row: bow.row,
    length: ship.length,
    orientation: ship.orientation,
    state,
    selected,
  };
}

export function ownShipOverlays(
  fleet: Fleet | null,
  shots: readonly Shot[]
): readonly Vessel[] {
  if (fleet === null) return [];
  const hits = new Set(
    shots.filter((shot) => shot.outcome !== 'miss').map((shot) => shot.cell)
  );
  return fleet.map((ship) => {
    const sunk = ship.cells.every((cell) => hits.has(cell));
    return shipOverlayFromPlaced(ship, sunk ? 'sunk' : 'afloat');
  });
}

export function sunkTargetShipOverlays(
  shots: readonly Shot[]
): readonly Vessel[] {
  const sunk = sunkShipCells(shots);
  const overlays: Vessel[] = [];
  for (const [ship, cells] of sunk) {
    const sorted = [...cells]
      .map((cell) => parseCellCoords(cell))
      .sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
    const first = sorted[0];
    const last = sorted.at(-1);
    if (first === undefined || last === undefined) continue;
    const orientation = first.row === last.row ? 'h' : 'v';
    overlays.push({
      ship,
      col: first.col,
      row: first.row,
      length: sorted.length,
      orientation,
      state: 'sunk',
    });
  }
  return overlays;
}

export function draftShipOverlays(
  draft: Draft,
  selected: ShipId | null,
  testId?: string
): readonly Vessel[] {
  const placed: Vessel[] = [];
  for (const ship of draft.values()) {
    placed.push({
      ...shipOverlayFromPlaced(ship, 'afloat', ship.ship === selected),
      bow: ship.bow,
      testId: testId ? `${testId}-ship-${ship.ship}` : undefined,
    });
  }
  return placed;
}

export function withPlacementPreview(
  placed: readonly Vessel[],
  preview: PlacementPreview | null
): readonly Vessel[] {
  const first = preview?.cells[0];
  if (!first || !preview.ship || !preview.orientation) return placed;
  const origin = parseCellCoords(first);
  return [
    ...placed,
    {
      ship: preview.ship,
      col: origin.col,
      row: origin.row,
      length: preview.cells.length,
      orientation: preview.orientation,
      state: preview.valid ? 'preview' : 'refused',
    },
  ];
}

export function ownFleetRoster(
  fleet: Fleet,
  shots: readonly Shot[]
): readonly FleetRosterShip[] {
  const hits = new Set(
    shots.filter((shot) => shot.outcome !== 'miss').map((shot) => shot.cell)
  );
  return fleet.map((placed) => {
    const { ship: id, length } = placed;
    const hitCount = placed.cells.filter((cell) => hits.has(cell)).length;
    return {
      id,
      name: shipName(id),
      length,
      hits: hitCount,
      sunk: hitCount >= length,
    };
  });
}

export function enemyFleetRoster(
  shots: readonly Shot[],
  mode?: string
): readonly FleetRosterShip[] {
  const sunk = sunkShipCells(shots);
  return boardFor(mode).ships.map(({ id, length }) => {
    const isSunk = sunk.has(id);
    return {
      id,
      name: shipName(id),
      length,
      hits: isSunk ? length : 0,
      sunk: isSunk,
    };
  });
}
