import { shipLength } from './battleship-board';
import { ORIENTATIONS, placementCells } from './battleship-fleet';
import type { BattleMode } from './battleship-rounds';
import { BATTLESHIP_PREFIX, type Shot } from './shot-codec';

export function sunkCellsConsistentFromHits(
  hitCells: ReadonlySet<string>,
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
    cells.every((at) => at === cell || hitCells.has(at))
  );
}

export function sunkCellsConsistent(
  shots: readonly Shot[],
  shot: Shot
): boolean {
  if (shot.cells === undefined) return true;
  const hits = new Set(
    shots.filter((prior) => prior.outcome === 'hit').map((prior) => prior.cell)
  );
  return sunkCellsConsistentFromHits(hits, shot);
}

export function positionPrefix(mode: BattleMode): string {
  if (mode === 'classic') return BATTLESHIP_PREFIX;
  if (mode === 'salvo' || mode === 'salvo-arcade') return `bs:3:${mode}:`;
  return `bs:2:${mode}:`;
}

export function positionMode(position: string): BattleMode | null {
  if (position.startsWith(BATTLESHIP_PREFIX)) return 'classic';
  for (const mode of [
    'streak',
    'arcade',
    'combo',
    'salvo',
    'salvo-arcade',
  ] as const)
    if (position.startsWith(positionPrefix(mode))) return mode;
  return null;
}
