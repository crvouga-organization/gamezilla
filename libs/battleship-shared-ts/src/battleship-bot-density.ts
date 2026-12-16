import { present } from '@pkgs/assert-root-shared-ts/present';
import { CELLS, cellCoordinates, SHIPS } from './battleship-board';
import { allPlacements, drawIndex } from './battleship-fleet';
import { minimumRemainingLength, type ShotIntel } from './battleship-intel';

const HIT_WEIGHT = 64;
const BIT_BLOCKED = 1;
const BIT_UNRESOLVED = 2;
const BIT_TARGETED = 4;
const CELL_INDEX = new Map<string, number>(
  CELLS.map((cell, index): [string, number] => [cell, index])
);
const PLACEMENTS = new Map<number, readonly (readonly number[])[]>(
  [...new Set(SHIPS.map((ship) => ship.length))].map((length) => [
    length,
    allPlacements(length).map((placement) =>
      placement.cells.map((cell) => present(CELL_INDEX.get(cell), 'CELL_INDEX'))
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

type WeightRule = {
  readonly flags: Uint8Array;
  readonly requireHits: boolean;
  readonly exactHitCount: number | null;
};

function countCoveredHits(
  cells: readonly number[],
  flags: Uint8Array
): number | null {
  let covered = 0;
  for (const index of cells) {
    const flag = flags[index] ?? 0;
    if ((flag & BIT_BLOCKED) !== 0) return null;
    if ((flag & BIT_UNRESOLVED) !== 0) covered += 1;
  }
  return covered;
}

function depositWeight(
  density: Float64Array,
  cells: readonly number[],
  flags: Uint8Array,
  weight: number
): void {
  for (const index of cells) {
    if (((flags[index] ?? 0) & BIT_TARGETED) === 0) {
      density[index] = (density[index] ?? 0) + weight;
    }
  }
}

function addPlacementWeight(
  density: Float64Array,
  cells: readonly number[],
  rule: WeightRule
): void {
  const covered = countCoveredHits(cells, rule.flags);
  if (covered === null) return;
  if (rule.requireHits && covered === 0) return;
  if (rule.exactHitCount !== null && covered < rule.exactHitCount) return;
  depositWeight(
    density,
    cells,
    rule.flags,
    rule.requireHits ? HIT_WEIGHT ** covered : 1
  );
}

function buildDensity(
  intel: ShotIntel,
  requireHits: boolean,
  exactHitCount: number | null
): Float64Array {
  const flags = new Uint8Array(CELLS.length);
  markBit(flags, intel.misses, BIT_BLOCKED);
  markBit(flags, intel.attributed, BIT_BLOCKED);
  markBit(flags, intel.unresolved, BIT_UNRESOLVED);
  markBit(flags, intel.targeted, BIT_TARGETED);
  const density = new Float64Array(CELLS.length);
  const rule: WeightRule = { flags, requireHits, exactHitCount };
  for (const ship of intel.afloat) {
    for (const cells of PLACEMENTS.get(ship.length) ?? []) {
      addPlacementWeight(density, cells, rule);
    }
  }
  return density;
}

function hasPositiveLegalScore(
  scores: Float64Array,
  legal: readonly string[]
): boolean {
  return legal.some((cell) => {
    const index = CELL_INDEX.get(cell);
    return index !== undefined && (scores[index] ?? 0) > 0;
  });
}

function densityScores(intel: ShotIntel): Float64Array {
  const hasUnresolved = intel.unresolved.length > 0;
  if (!hasUnresolved) return buildDensity(intel, false, null);
  const exact = intel.afloat.length === 1 ? intel.unresolved.length : null;
  const targeted = buildDensity(intel, true, exact);
  if (hasPositiveLegalScore(targeted, intel.legal)) return targeted;
  if (exact !== null) {
    const relaxed = buildDensity(intel, true, null);
    if (hasPositiveLegalScore(relaxed, intel.legal)) return relaxed;
  }
  return buildDensity(intel, false, null);
}

function scoresToMap(scores: Float64Array): ReadonlyMap<string, number> {
  const density = new Map<string, number>();
  for (let index = 0; index < scores.length; index += 1) {
    const score = scores[index] ?? 0;
    if (score > 0) density.set(present(CELLS[index], 'CELLS[index]'), score);
  }
  return density;
}

export function shotDensity(intel: ShotIntel): ReadonlyMap<string, number> {
  return scoresToMap(densityScores(intel));
}

export function huntDensity(intel: ShotIntel): ReadonlyMap<string, number> {
  return scoresToMap(buildDensity(intel, false, null));
}

function parityFilter(
  cells: readonly string[],
  stride: number
): readonly string[] {
  return cells.filter((cell) => {
    const at = present(cellCoordinates(cell), 'cellCoordinates(cell)');
    return (at.column + at.row) % stride === 0;
  });
}

export function densestCell(
  intel: ShotIntel,
  random: () => number
): string | null {
  if (intel.legal.length === 0) return null;
  const scores = densityScores(intel);
  const pool = huntCandidatePool(intel, scores);
  let best = -1;
  let densest: string[] = [];
  for (const cell of pool) {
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

function huntCandidatePool(
  intel: ShotIntel,
  scores: Float64Array
): readonly string[] {
  if (intel.unresolved.length > 0) return intel.legal;
  const stride = minimumRemainingLength(intel);
  const parity = parityFilter(intel.legal, stride).filter((cell) => {
    const index = CELL_INDEX.get(cell);
    return index !== undefined && (scores[index] ?? 0) > 0;
  });
  return parity.length > 0 ? parity : intel.legal;
}
