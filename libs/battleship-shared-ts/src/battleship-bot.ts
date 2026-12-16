import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  BotDifficulty,
  GameBots,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { BOT_DIFFICULTIES } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  BOARD_SIZE,
  cellCoordinates,
  offsetCell,
  orthogonalNeighbours,
} from './battleship-board';
import {
  densestCell,
  huntDensity,
  shotDensity,
} from './battleship-bot-density';
import { drawIndex } from './battleship-fleet';
import {
  minimumRemainingLength,
  type ShotIntel,
  shotIntel,
} from './battleship-intel';
import {
  type BattleshipPosition,
  readBattleshipPosition,
} from './battleship-position';
import {
  hasPowers,
  POWERS,
  type Power,
  roundCells,
  roundProposal,
} from './battleship-rounds';

const AXES = [
  { dc: 1, dr: 0 },
  { dc: 0, dr: 1 },
] as const;
type Axis = (typeof AXES)[number];

function pick(cells: readonly string[], random: () => number): string | null {
  return cells.length === 0
    ? null
    : present(
        cells[drawIndex(random, cells.length)],
        'cells[drawIndex(random, cells.length)]'
      );
}
function distinct(cells: readonly string[]): readonly string[] {
  return [...new Set(cells)];
}
function runEnd(
  cell: string,
  axis: Axis,
  direction: number,
  hits: ReadonlySet<string>
): string | null {
  for (let step = 1; step <= BOARD_SIZE; step++) {
    const next = offsetCell(cell, axis, direction * step);
    if (next === null || !hits.has(next)) return next;
  }
  return null;
}
function runEnds(
  cell: string,
  axis: Axis,
  hits: ReadonlySet<string>
): readonly string[] {
  const ends: string[] = [];
  for (const direction of [1, -1]) {
    const end = runEnd(cell, axis, direction, hits);
    if (end !== null) ends.push(end);
  }
  return ends;
}
function alignedExtensions(
  hits: ReadonlySet<string>,
  unresolved: readonly string[],
  open: (cell: string) => boolean
): readonly string[] {
  const extensions = unresolved.flatMap((cell) =>
    AXES.filter((axis) => {
      const next = offsetCell(cell, axis);
      return next !== null && hits.has(next);
    }).flatMap((axis) => runEnds(cell, axis, hits))
  );
  return distinct(extensions.filter(open));
}

function targetCells(intel: ShotIntel): readonly string[] {
  const hits = new Set(intel.unresolved);
  const open = (cell: string) => !intel.targeted.has(cell);
  const lined = alignedExtensions(hits, intel.unresolved, open);
  const raw =
    lined.length > 0
      ? lined
      : distinct(intel.unresolved.flatMap(orthogonalNeighbours).filter(open));
  const density = shotDensity(intel);
  const viable = raw.filter((cell) => density.has(cell));
  return viable.length > 0 ? viable : raw;
}

function huntCells(intel: ShotIntel): readonly string[] {
  const stride = minimumRemainingLength(intel);
  const density = huntDensity(intel);
  const open = intel.legal.filter((cell) => density.has(cell));
  const viable = open.length > 0 ? open : intel.legal;
  const parity = viable.filter((cell) => {
    const at = present(cellCoordinates(cell), 'cellCoordinates(cell)');
    return (at.column + at.row) % stride === 0;
  });
  return parity.length > 0 ? parity : viable;
}

function huntAndTarget(intel: ShotIntel, random: () => number): string | null {
  const targets = targetCells(intel);
  return pick(targets.length > 0 ? targets : huntCells(intel), random);
}

export function chooseBattleshipShot(
  position: string,
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  const battle = readBattleshipPosition(position);
  if (battle === null) return null;
  const intel = shotIntel(battle);
  if (intel.legal.length === 0) return null;
  const cell =
    difficulty === 'easy'
      ? pick(intel.legal, random)
      : difficulty === 'medium'
        ? huntAndTarget(intel, random)
        : densestCell(intel, random);
  if (!cell || !hasPowers(battle.mode) || difficulty === 'easy') return cell;
  return difficulty === 'hard'
    ? chooseHardRound(battle, intel, cell)
    : chooseMediumRound(battle, intel, cell);
}

function chooseMediumRound(
  battle: BattleshipPosition,
  intel: ShotIntel,
  cell: string
): string {
  const available = POWERS.filter(
    (power) => !battle.spent?.[battle.turn].includes(power)
  );
  const aligned = intel.unresolved.find((hit) =>
    orthogonalNeighbours(hit).includes(cell)
  );
  const preferred = aligned
    ? aligned[0] === cell[0]
      ? 'column'
      : 'row'
    : 'pulse';
  const round = available.includes(preferred) ? preferred : available[0];
  if (!round) return cell;
  const area = roundCells(round, cell, intel.targeted);
  return area.length > 1 && (aligned || area.length >= 3)
    ? roundProposal(round, cell)
    : cell;
}

function scoreArea(
  area: readonly string[],
  scores: ReadonlyMap<string, number>
): number {
  let sum = 0;
  for (const cell of area) sum += scores.get(cell) ?? 0;
  return sum;
}

function bestHardAnchor(
  power: Power,
  intel: ShotIntel,
  scores: ReadonlyMap<string, number>,
  minSpan: number
): { readonly anchor: string; readonly value: number } | null {
  let best: { readonly anchor: string; readonly value: number } | null = null;
  for (const anchor of intel.legal) {
    const area = roundCells(power, anchor, intel.targeted);
    if (area.length < minSpan || area.some((at) => !scores.has(at))) continue;
    const value = scoreArea(area, scores);
    if (best === null || value > best.value) best = { anchor, value };
  }
  return best;
}

function chooseHardTargetRound(
  available: readonly Power[],
  intel: ShotIntel,
  cell: string,
  scores: ReadonlyMap<string, number>
): string | null {
  const hits = new Set(intel.unresolved);
  const aligned = intel.unresolved.find((hit) =>
    orthogonalNeighbours(hit).includes(cell)
  );
  if (aligned) {
    const axisPower: Power = aligned[0] === cell[0] ? 'column' : 'row';
    if (available.includes(axisPower)) {
      const candidate = bestLineAnchor(axisPower, intel, scores, cell);
      if (candidate !== null) return candidate;
    }
  }
  if (!available.includes('pulse')) return null;
  const minSpan = intel.legal.length <= 12 ? 3 : 4;
  return bestPulseTarget(intel, scores, hits, minSpan);
}

function bestLineAnchor(
  power: 'row' | 'column',
  intel: ShotIntel,
  scores: ReadonlyMap<string, number>,
  focus: string
): string | null {
  let best: { readonly anchor: string; readonly value: number } | null = null;
  for (const anchor of intel.legal) {
    const area = roundCells(power, anchor, intel.targeted);
    if (area.length < 2 || !area.includes(focus)) continue;
    const viable = area.filter((at) => scores.has(at)).length;
    if (viable < 2) continue;
    const value = scoreArea(area, scores);
    if (best === null || value > best.value) best = { anchor, value };
  }
  return best === null ? null : roundProposal(power, best.anchor);
}

function bestPulseTarget(
  intel: ShotIntel,
  scores: ReadonlyMap<string, number>,
  hits: ReadonlySet<string>,
  minSpan: number
): string | null {
  let best: { readonly anchor: string; readonly value: number } | null = null;
  for (const anchor of intel.legal) {
    const area = roundCells('pulse', anchor, intel.targeted);
    if (area.length < minSpan) continue;
    const hitNeighbors = area.filter((at) =>
      orthogonalNeighbours(at).some((near) => hits.has(near))
    ).length;
    if (hitNeighbors < 2) continue;
    const value = scoreArea(area, scores);
    if (best === null || value > best.value) best = { anchor, value };
  }
  return best === null ? null : roundProposal('pulse', best.anchor);
}

function chooseHardHuntRound(
  available: readonly Power[],
  intel: ShotIntel,
  scores: ReadonlyMap<string, number>
): string | null {
  if (
    available.includes('pulse') &&
    (intel.targeted.size >= 4 || intel.legal.length <= 25)
  ) {
    const pulse = bestHardAnchor('pulse', intel, scores, 5);
    if (pulse !== null) return roundProposal('pulse', pulse.anchor);
  }
  if (intel.targeted.size < 8 && intel.legal.length > 20) return null;
  for (const power of ['row', 'column'] as const) {
    if (!available.includes(power)) continue;
    const line = bestHardAnchor(power, intel, scores, 3);
    if (line !== null) return roundProposal(power, line.anchor);
  }
  return null;
}

function chooseHardRound(
  battle: BattleshipPosition,
  intel: ShotIntel,
  cell: string
): string {
  const available = POWERS.filter(
    (power) => !battle.spent?.[battle.turn].includes(power)
  );
  if (available.length === 0) return cell;
  const scores = shotDensity(intel);
  const chosen =
    intel.unresolved.length > 0
      ? chooseHardTargetRound(available, intel, cell, scores)
      : chooseHardHuntRound(available, intel, scores);
  return chosen ?? cell;
}

export const battleshipBots: GameBots = {
  difficulties: BOT_DIFFICULTIES,
  choose: chooseBattleshipShot,
};
