import { boardFor, type ShipId, shipLength } from './battleship-board';
import { ORIENTATIONS, placementCells } from './battleship-fleet';
import type { BattleMode } from './battleship-rounds';
import { isValidBattleMode } from './battleship-salvo';
import { chebyshevNeighbours, isNoTouch, shipHalo } from './battleship-spacing';
import { BATTLESHIP_PREFIX, type Shot } from './shot-codec';

export function sunkCellsConsistentFromHits(
  unclaimedHits: ReadonlySet<string>,
  { cell, cells, ship }: Shot
): boolean {
  if (cells === undefined) return true;
  const bow = cells[0];
  if (bow === undefined || ship === undefined || !cells.includes(cell))
    return false;
  const length = shipLength(ship);
  return (
    cells.length === length &&
    ORIENTATIONS.some((orientation) => {
      const placement = placementCells({ bow, orientation }, length);
      return placement?.every((at, index) => at === cells[index]);
    }) &&
    cells.every((at) => at === cell || unclaimedHits.has(at))
  );
}

export function updateUnclaimedHits(unclaimed: Set<string>, shot: Shot): void {
  if (shot.outcome === 'hit') unclaimed.add(shot.cell);
  for (const cell of shot.cells ?? []) unclaimed.delete(cell);
}

export function sunkCellsConsistent(
  shots: readonly Shot[],
  shot: Shot
): boolean {
  if (shot.cells === undefined) return true;
  const unclaimed = new Set<string>();
  for (const prior of shots) updateUnclaimedHits(unclaimed, prior);
  return sunkCellsConsistentFromHits(unclaimed, shot);
}

const LEGACY_V2_MODES = new Set<string>(['streak', 'arcade', 'combo']);

export function positionPrefix(mode: BattleMode): string {
  if (mode === 'classic') return BATTLESHIP_PREFIX;
  if (mode.includes('!')) return `bs:4:${mode}:`;
  if (LEGACY_V2_MODES.has(mode)) return `bs:2:${mode}:`;
  return `bs:3:${mode}:`;
}

export function positionMode(position: string): BattleMode | null {
  if (position.startsWith(BATTLESHIP_PREFIX)) return 'classic';
  const end = position.indexOf(':', 5);
  const mode = end > 5 ? position.slice(5, end) : '';
  return isValidBattleMode(mode) && position.startsWith(positionPrefix(mode))
    ? mode
    : null;
}

export function clearedHaloForShots(
  shots: readonly Shot[],
  mode?: string
): ReadonlySet<string> {
  if (!mode || mode === 'classic') return new Set();
  const targeted = new Set(shots.map((shot) => shot.cell));
  const cleared = new Set<string>();
  for (const shot of shots) {
    for (const cell of inferredWater(shot, mode)) {
      if (boardFor(mode).contains(cell) && !targeted.has(cell))
        cleared.add(cell);
    }
  }
  return cleared;
}

function inferredWater(shot: Shot, mode?: string): Iterable<string> {
  if (shot.contacts === 0) return chebyshevNeighbours(shot.cell);
  if (isNoTouch(mode) && shot.outcome === 'sunk' && shot.cells)
    return shipHalo(shot.cells);
  return [];
}

export function blockedTargetCells(
  shots: readonly Shot[],
  mode?: string
): ReadonlySet<string> {
  const blocked = new Set(shots.map((shot) => shot.cell));
  if (!mode || mode === 'classic') return blocked;
  for (const shot of shots) {
    for (const cell of inferredWater(shot, mode))
      if (boardFor(mode).contains(cell)) blocked.add(cell);
  }
  return blocked;
}

type Hull = readonly string[];

function possibleHulls(
  ship: ShipId,
  shot: Shot,
  hits: ReadonlySet<string>
): Hull[] {
  if (shot.cells) return [shot.cells];
  const length = shipLength(ship);
  const options: Hull[] = [];
  for (const bow of [...hits, shot.cell]) {
    for (const orientation of ORIENTATIONS) {
      const cells = placementCells({ bow, orientation }, length);
      if (
        cells?.includes(shot.cell) &&
        cells.every((at) => at === shot.cell || hits.has(at))
      )
        options.push(cells);
    }
  }
  return options;
}

function extendAssignments(
  assignments: Set<string>[],
  options: Hull[]
): Set<string>[] {
  const result: Set<string>[] = [];
  for (const taken of assignments) {
    for (const cells of options) {
      if (cells.every((at) => !taken.has(at)))
        result.push(new Set([...taken, ...cells]));
    }
  }
  return result;
}

export function hiddenHullsConsistent(
  prior: readonly Shot[],
  next: Shot
): boolean {
  if (!next.ship) return true;
  if (next.cells && !prior.some((shot) => shot.ship && !shot.cells))
    return true;
  const hits = new Set<string>();
  let assignments = [new Set<string>()];
  for (const shot of [...prior, next]) {
    if (shot.outcome === 'hit') hits.add(shot.cell);
    if (shot.ship)
      assignments = extendAssignments(
        assignments,
        possibleHulls(shot.ship, shot, hits)
      );
  }
  return assignments.length > 0;
}
