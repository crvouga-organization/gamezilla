import { type ShipId, shipLength } from './battleship-board';
import { ORIENTATIONS, placementCells } from './battleship-fleet';
import type { Shot } from './shot-codec';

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
