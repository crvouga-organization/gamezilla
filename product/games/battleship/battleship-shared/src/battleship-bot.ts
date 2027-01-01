import { present } from '@platform/assert-shared/present';
import { BOT_DIFFICULTIES } from '@platform/turn-game-shared/game-capabilities';
import type {
  BotDifficulty,
  GameBots,
} from '@platform/turn-game-shared/game-rules';
import { densestCell, densestSalvo } from './battleship-bot-density';
import { drawIndex } from './battleship-fleet';
import {
  cellCoordinates,
  MAX_SIZE,
  offsetCell,
  orthogonalNeighbours,
} from './battleship-grid';
import { type ShotIntel, shotIntel } from './battleship-intel';
import {
  availablePowers,
  type BattleshipPosition,
  readBattleshipPosition,
  untargetedCells,
} from './battleship-position';
import {
  hasPowers,
  isSalvo,
  roundCells,
  roundProposal,
} from './battleship-rounds';
import { hasDrops, salvoProposal, salvoShotCount } from './battleship-salvo';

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
  for (let step = 1; step <= MAX_SIZE; step++) {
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
export function targetCells(intel: ShotIntel): readonly string[] {
  const hits = new Set(intel.unresolved);
  const open = (cell: string) => intel.legal.includes(cell);
  const extensions = intel.unresolved.flatMap((cell) =>
    AXES.filter((axis) => {
      const next = offsetCell(cell, axis);
      return next !== null && hits.has(next);
    }).flatMap((axis) => runEnds(cell, axis, hits))
  );
  const lined = distinct(extensions.filter(open));
  if (lined.length > 0) return lined;
  return distinct(intel.unresolved.flatMap(orthogonalNeighbours).filter(open));
}
function huntCells(intel: ShotIntel): readonly string[] {
  if (intel.afloat.some((ship) => ship.length === 1)) return intel.legal;
  const parity = intel.legal.filter((cell) => {
    const at = present(cellCoordinates(cell), 'cellCoordinates(cell)');
    return (at.column + at.row) % 2 === 0;
  });
  return parity.length > 0 ? parity : intel.legal;
}
function huntAndTarget(intel: ShotIntel, random: () => number): string | null {
  const targets = targetCells(intel);
  return pick(targets.length > 0 ? targets : huntCells(intel), random);
}
function pickMany(
  cells: readonly string[],
  count: number,
  random: () => number
): readonly string[] {
  const pool = [...cells];
  const chosen: string[] = [];
  const limit = Math.min(count, pool.length);
  for (let i = 0; i < limit; i += 1) {
    const idx = drawIndex(random, pool.length);
    const cell = present(pool[idx], 'pool[idx]');
    chosen.push(cell);
    pool.splice(idx, 1);
  }
  return chosen;
}
function huntAndTargetSalvo(
  intel: ShotIntel,
  count: number,
  random: () => number
): readonly string[] {
  const chosen: string[] = [];
  const picked = new Set<string>();
  const addFrom = (pool: readonly string[]) => {
    const open = pool.filter((cell) => !picked.has(cell));
    const needed = count - chosen.length;
    if (needed <= 0 || open.length === 0) return;
    for (const cell of pickMany(open, needed, random)) {
      chosen.push(cell);
      picked.add(cell);
    }
  };
  addFrom(targetCells(intel));
  addFrom(huntCells(intel));
  addFrom(intel.legal);
  return chosen;
}
function dropTarget(
  battle: BattleshipPosition,
  intel: ShotIntel,
  difficulty: BotDifficulty
): string | null {
  if (difficulty === 'easy' || intel.unresolved.length > 0) return null;
  const drop = battle.drops?.[battle.turn] ?? null;
  return drop !== null && intel.legal.includes(drop) ? drop : null;
}

function pickSalvoCells(
  intel: ShotIntel,
  count: number,
  difficulty: BotDifficulty,
  random: () => number
): readonly string[] {
  if (difficulty === 'easy') return pickMany(intel.legal, count, random);
  if (difficulty === 'medium') return huntAndTargetSalvo(intel, count, random);
  return densestSalvo(intel, count, random);
}

function salvoPowerProposal(
  battle: BattleshipPosition,
  intel: ShotIntel,
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  const anchor =
    difficulty === 'hard'
      ? densestCell(intel, random)
      : huntAndTarget(intel, random);
  if (anchor === null) return null;
  const power = chooseRound(battle, intel, anchor);
  return power !== anchor ? power : null;
}

function chooseSalvo(
  battle: BattleshipPosition,
  intel: ShotIntel,
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  const count = salvoShotCount(battle, intel.legal.length);
  if (count <= 0) return null;
  if (hasPowers(battle.mode) && count <= 2) {
    const power = salvoPowerProposal(battle, intel, difficulty, random);
    if (power !== null) return power;
  }
  const cells = pickSalvoCells(intel, count, difficulty, random);
  if (cells.length === 0) return null;
  const drop = dropTarget(battle, intel, difficulty);
  if (drop !== null && !cells.includes(drop))
    return salvoProposal([drop, ...cells.slice(0, count - 1)]);
  return salvoProposal(cells);
}

function pickStandardCell(
  intel: ShotIntel,
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  if (difficulty === 'easy') return pick(intel.legal, random);
  if (difficulty === 'medium') return huntAndTarget(intel, random);
  return densestCell(intel, random);
}

export function chooseBattleshipShot(
  position: string,
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  const battle = readBattleshipPosition(position);
  if (battle === null) return null;
  if (difficulty === 'easy' && !battle.mode)
    return pick(untargetedCells(battle), random);
  const intel = shotIntel(battle);
  if (intel.legal.length === 0) return null;
  if (isSalvo(battle.mode))
    return chooseSalvo(battle, intel, difficulty, random);
  const cell =
    dropTarget(battle, intel, difficulty) ??
    pickStandardCell(intel, difficulty, random);
  if (!cell || !hasPowers(battle.mode)) return cell;
  return chooseRound(battle, intel, cell);
}
function chooseRound(
  battle: BattleshipPosition,
  intel: ShotIntel,
  cell: string
): string {
  const available = availablePowers(battle, battle.turn);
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
  if (round === 'radar' && hasDrops(battle.mode))
    return roundProposal('radar', cell);
  const blocked = new Set([...intel.targeted, ...intel.cleared]);
  const area = roundCells(round, cell, blocked, battle.mode);
  return area.length > 1 && (aligned || area.length >= 3)
    ? roundProposal(round, cell)
    : cell;
}
export const BATTLESHIP_BOT_DELAY_MS = 2000;

export const battleshipBots: GameBots = {
  difficulties: BOT_DIFFICULTIES,
  delayMs: BATTLESHIP_BOT_DELAY_MS,
  choose: chooseBattleshipShot,
};
