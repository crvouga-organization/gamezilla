import { present } from '@platform/assert-shared/present';
import { HULLS as SHIPS } from './battleship-board';
import { allPlacements, drawIndex } from './battleship-fleet';
import { ALL_CELLS as CELLS, orthogonalNeighbours } from './battleship-grid';
import type { ShotIntel } from './battleship-intel';

const HIT_WEIGHT = 20;
const BIT_BLOCKED = 1;
const BIT_UNRESOLVED = 2;
const BIT_TARGETED = 4;
const CELL_INDEX = new Map<string, number>(
  CELLS.map((cell, index): [string, number] => [cell, index])
);
function indexedPlacements(length: number, size: number) {
  return allPlacements(length, size).map((placement) =>
    placement.cells.map((cell) => present(CELL_INDEX.get(cell), 'CELL_INDEX'))
  );
}
const PLACEMENTS = new Map(
  [8, 10, 12].map((size) => [
    size,
    new Map<number, readonly (readonly number[])[]>(
      [...new Set(SHIPS.map((ship) => ship.length))].map((length) => [
        length,
        indexedPlacements(length, size),
      ])
    ),
  ])
);

function markBit(
  flags: Uint8Array,
  cells: Iterable<string>,
  bit: number
): void {
  for (const cell of cells) {
    const index = CELL_INDEX.get(cell);
    if (index !== undefined) flags[index] = (flags[index] ?? 0) | bit;
  }
}

function addPlacementWeight(
  density: Float64Array,
  cells: readonly number[],
  flags: Uint8Array
): void {
  let covered = 0;
  for (const index of cells) {
    const flag = flags[index] ?? 0;
    if ((flag & BIT_BLOCKED) !== 0) return;
    if ((flag & BIT_UNRESOLVED) !== 0) covered += 1;
  }
  const weight = HIT_WEIGHT ** covered;
  for (const index of cells) {
    if (((flags[index] ?? 0) & BIT_TARGETED) === 0) {
      density[index] = (density[index] ?? 0) + weight;
    }
  }
}

function densityScores(intel: ShotIntel): Float64Array {
  const flags = new Uint8Array(CELLS.length);
  const placements = present(
    PLACEMENTS.get(intel.size ?? 10),
    'board dimensions'
  );
  markBit(flags, intel.misses, BIT_BLOCKED);
  markBit(flags, intel.attributed, BIT_BLOCKED);
  markBit(flags, intel.cleared, BIT_BLOCKED | BIT_TARGETED);
  markBit(flags, intel.unresolved, BIT_UNRESOLVED);
  markBit(flags, intel.targeted, BIT_TARGETED);
  const density = new Float64Array(CELLS.length);
  for (const ship of intel.afloat) {
    for (const cells of placements.get(ship.length) ?? []) {
      addPlacementWeight(density, cells, flags);
    }
  }
  return density;
}

function positiveScores(scores: Float64Array): ReadonlyMap<string, number> {
  const density = new Map<string, number>();
  for (let index = 0; index < scores.length; index += 1) {
    const score = scores[index] ?? 0;
    if (score > 0) density.set(present(CELLS[index], 'CELLS[index]'), score);
  }
  return density;
}

export function shotDensity(intel: ShotIntel): ReadonlyMap<string, number> {
  return positiveScores(densityScores(intel));
}

export function densestCell(
  intel: ShotIntel,
  random: () => number
): string | null {
  if (intel.legal.length === 0) return null;
  const scores = densityScores(intel);
  let best = -1;
  let densest: string[] = [];
  for (const cell of intel.legal) {
    const index = CELL_INDEX.get(cell);
    const weight = index === undefined ? 0 : (scores[index] ?? 0);
    if (weight > best) {
      best = weight;
      densest = [cell];
    } else if (weight === best) {
      densest.push(cell);
    }
  }
  return present(
    densest[drawIndex(random, densest.length)],
    'densest[drawIndex(random, densest.length)]'
  );
}

function highestScoredCell(
  remaining: ReadonlySet<string>,
  scores: Float64Array,
  random: () => number
): string {
  let best = -1;
  let candidates: string[] = [];
  for (const cell of remaining) {
    const index = CELL_INDEX.get(cell);
    const weight = index === undefined ? 0 : (scores[index] ?? 0);
    if (weight > best) {
      best = weight;
      candidates = [cell];
    } else if (weight === best) {
      candidates.push(cell);
    }
  }
  return present(
    candidates[drawIndex(random, candidates.length)],
    'candidates[drawIndex(random, candidates.length)]'
  );
}

function discountNeighbors(scores: Float64Array, cell: string): void {
  for (const neighbor of orthogonalNeighbours(cell)) {
    const idx = CELL_INDEX.get(neighbor);
    if (idx !== undefined) scores[idx] = (scores[idx] ?? 0) * 0.55;
  }
}

function pickSalvo(
  intel: ShotIntel,
  count: number,
  random: () => number,
  scores: Float64Array
): readonly string[] {
  const limit = Math.min(count, intel.legal.length);
  if (limit <= 0) return [];
  const remaining = new Set(intel.legal);
  const hunting = intel.unresolved.length === 0;
  const chosen: string[] = [];
  for (let step = 0; step < limit; step += 1) {
    const picked = highestScoredCell(remaining, scores, random);
    chosen.push(picked);
    remaining.delete(picked);
    if (hunting) discountNeighbors(scores, picked);
  }
  return chosen;
}

export function densestSalvo(
  intel: ShotIntel,
  count: number,
  random: () => number
): readonly string[] {
  return pickSalvo(intel, count, random, densityScores(intel));
}

export function hintSalvo(intel: ShotIntel, count: number) {
  const density = densityScores(intel);
  const scores = [...positiveScores(density)];
  const cells = pickSalvo(intel, count, () => 0, density);
  return { cells, scores };
}
