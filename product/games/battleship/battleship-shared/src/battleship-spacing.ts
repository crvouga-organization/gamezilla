import { type BoardSpec, boardFor, CLASSIC } from './battleship-board';
import { offsetCell } from './battleship-grid';

const SURROUNDING = [
  { dc: -1, dr: -1 },
  { dc: 0, dr: -1 },
  { dc: 1, dr: -1 },
  { dc: -1, dr: 0 },
  { dc: 1, dr: 0 },
  { dc: -1, dr: 1 },
  { dc: 0, dr: 1 },
  { dc: 1, dr: 1 },
] as const;

export function isNoTouch(mode?: string): boolean {
  mode = mode?.slice(mode.indexOf('!') + 1);
  return mode === 'notouch' || (mode?.endsWith('-notouch') ?? false);
}

export function setupBoard(position?: string): BoardSpec {
  return position?.startsWith('bs:4:')
    ? boardFor(position.split(':')[2])
    : CLASSIC;
}

export function isNoTouchPosition(position?: string): boolean {
  if (!position || !/^bs:[34]:/.test(position)) return false;
  const end = position.indexOf(':', 5);
  return end > 5 && isNoTouch(position.slice(5, end));
}

export function chebyshevNeighbours(cell: string): readonly string[] {
  const result: string[] = [];
  for (const delta of SURROUNDING) {
    const next = offsetCell(cell, delta);
    if (next !== null) result.push(next);
  }
  return result;
}

export function shipHalo(cells: readonly string[]): ReadonlySet<string> {
  const own = new Set(cells);
  const halo = new Set<string>();
  for (const cell of cells) {
    for (const neighbor of chebyshevNeighbours(cell)) {
      if (!own.has(neighbor)) halo.add(neighbor);
    }
  }
  return halo;
}

export function fleetHasTouchingShips(
  fleet: readonly { readonly cells: readonly string[] }[]
): boolean {
  const blocked = new Set<string>();
  for (const ship of fleet) {
    if (ship.cells.some((cell) => blocked.has(cell))) return true;
    for (const cell of ship.cells) blocked.add(cell);
    for (const cell of shipHalo(ship.cells)) blocked.add(cell);
  }
  return false;
}

export function radarArea(cell: string, mode?: string) {
  return [cell, ...chebyshevNeighbours(cell)].filter(boardFor(mode).contains);
}

export function radarContacts(
  fleet: readonly { readonly cells: readonly string[] }[],
  cell: string
) {
  return [cell, ...chebyshevNeighbours(cell)].filter((at) =>
    fleet.some((ship) => ship.cells.includes(at))
  ).length;
}
