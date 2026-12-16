import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  cropSokobanWalls,
  validateSokobanDefinition,
} from './sokoban-definition';
import { writeSokobanNotation } from './sokoban-notation';
import {
  applySokobanMove,
  decodeSokobanAction,
  initialSokobanPosition,
  sokobanComplete,
} from './sokoban-position';
import { solveSokobanByPushes } from './sokoban-push-solver';
import {
  boardFromRows,
  countUnvisitedOpen2x2,
  reachableStandable,
  sokobanSymmetryKey,
  standableNeighborCount,
  unvisited2x2PruneCandidate,
} from './sokoban-rows';
import type { SokobanBoard, SokobanSquare } from './sokoban-types';

export type BoxobanLevel = {
  readonly number: number;
  readonly rows: readonly string[];
};

export type SolvedBoxobanLevel = {
  readonly number: number;
  readonly board: string;
  readonly solution: string;
  readonly pushes: number;
};

const LEVEL_SIZE = 10;
const LEVEL_ROW = /^[# $.@*+]{10}$/u;

export function parseBoxobanFile(text: string): BoxobanLevel[] {
  const levels: BoxobanLevel[] = [];
  let current: { number: number; rows: string[] } | null = null;
  for (const [index, line] of text.split('\n').entries()) {
    const header = /^;\s*(\d+)\s*$/u.exec(line);
    if (header) {
      if (current) levels.push(finish(current));
      current = { number: Number(header[1]), rows: [] };
    } else if (line.trim() === '') {
      continue;
    } else if (current && LEVEL_ROW.test(line)) {
      current.rows.push(line);
    } else {
      throw new Error(`Boxoban file line ${index + 1} is not part of a level`);
    }
  }
  if (current) levels.push(finish(current));
  return levels;
}

function finish(level: { number: number; rows: string[] }): BoxobanLevel {
  if (level.rows.length !== LEVEL_SIZE)
    throw new Error(`Boxoban level ${level.number} does not have ten rows`);
  return level;
}

export type SokobanSolutionAnalysis = {
  readonly valid: boolean;
  readonly moves: number;
  readonly pushes: number;
  readonly visited: ReadonlySet<number>;
  readonly reachableCount: number;
  readonly unusedFloor: number;
  readonly unusedRatio: number;
  readonly unvisitedDeadAlcoves: number;
  readonly unvisitedOpen2x2: number;
  readonly allCratesMoved: boolean;
};

type GridShape = Pick<SokobanBoard, 'width' | 'height' | 'squares'>;

function emptyAnalysis(): SokobanSolutionAnalysis {
  return {
    valid: false,
    moves: 0,
    pushes: 0,
    visited: new Set(),
    reachableCount: 0,
    unusedFloor: 0,
    unusedRatio: 1,
    unvisitedDeadAlcoves: 0,
    unvisitedOpen2x2: 0,
    allCratesMoved: false,
  };
}

function markMovedCrates(
  beforeCrates: readonly { readonly x: number; readonly y: number }[],
  afterCrates: readonly { readonly x: number; readonly y: number }[],
  moved: boolean[]
): void {
  for (let i = 0; i < beforeCrates.length; i += 1) {
    const before = beforeCrates[i];
    const after = afterCrates[i];
    if (
      before !== undefined &&
      after !== undefined &&
      (before.x !== after.x || before.y !== after.y)
    )
      moved[i] = true;
  }
}

function replaySolutionTrace(board: SokobanBoard, moves: string) {
  const start = initialSokobanPosition(board);
  if (!start.valid) return null;
  let position = start.value;
  const visited = new Set<number>([
    position.worker.y * board.width + position.worker.x,
    ...position.crates.map((crate) => crate.y * board.width + crate.x),
  ]);
  const moved = Array.from({ length: position.crates.length }, () => false);
  for (const move of moves) {
    const direction = decodeSokobanAction(move);
    if (!direction.valid) return null;
    const next = applySokobanMove(board, position, direction.value);
    if (!next.valid) return null;
    markMovedCrates(position.crates, next.value.crates, moved);
    position = next.value;
    visited.add(position.worker.y * board.width + position.worker.x);
    for (const crate of position.crates)
      visited.add(crate.y * board.width + crate.x);
  }
  if (!sokobanComplete(board, position)) return null;
  return { position, visited, allCratesMoved: moved.every(Boolean) };
}

function summarizeUnusedFloor(
  board: GridShape,
  reached: ReadonlySet<number>,
  visited: ReadonlySet<number>
): { readonly unusedFloor: number; readonly unvisitedDeadAlcoves: number } {
  let unusedFloor = 0;
  let unvisitedDeadAlcoves = 0;
  for (const index of reached) {
    if (visited.has(index)) continue;
    unusedFloor += 1;
    if (
      board.squares[index] === 'floor' &&
      standableNeighborCount(board, reached, index) <= 1
    )
      unvisitedDeadAlcoves += 1;
  }
  return { unusedFloor, unvisitedDeadAlcoves };
}

export function analyzeSokobanSolution(
  board: SokobanBoard,
  moves: string
): SokobanSolutionAnalysis {
  const trace = replaySolutionTrace(board, moves);
  if (trace === null) return emptyAnalysis();

  const reached = reachableStandable(board);
  const { unusedFloor, unvisitedDeadAlcoves } = summarizeUnusedFloor(
    board,
    reached,
    trace.visited
  );

  return {
    valid: true,
    moves: trace.position.moves,
    pushes: trace.position.pushes,
    visited: trace.visited,
    reachableCount: reached.size,
    unusedFloor,
    unusedRatio: reached.size === 0 ? 1 : unusedFloor / reached.size,
    unvisitedDeadAlcoves,
    unvisitedOpen2x2: countUnvisitedOpen2x2(board, reached, trace.visited),
    allCratesMoved: trace.allCratesMoved,
  };
}

function pruneAlcovePass(
  board: SokobanBoard,
  squares: SokobanSquare[],
  visited: ReadonlySet<number>
): boolean {
  const grid: GridShape = {
    width: board.width,
    height: board.height,
    squares,
  };
  const reached = reachableStandable({ ...grid, worker: board.worker });
  let changed = false;
  for (const index of reached) {
    if (visited.has(index) || squares[index] !== 'floor') continue;
    if (standableNeighborCount(grid, reached, index) <= 1) {
      squares[index] = 'wall';
      changed = true;
    }
  }
  return changed;
}

function pruneDeadAlcoves(
  board: SokobanBoard,
  squares: SokobanSquare[],
  visited: ReadonlySet<number>
): void {
  for (let pass = 0; pass < squares.length; pass += 1) {
    if (!pruneAlcovePass(board, squares, visited)) break;
  }
}

function closeOpen2x2Areas(
  board: SokobanBoard,
  squares: SokobanSquare[],
  visited: ReadonlySet<number>
): void {
  const grid: GridShape = {
    width: board.width,
    height: board.height,
    squares,
  };
  for (let step = 0; step < squares.length; step += 1) {
    const reached = reachableStandable({ ...grid, worker: board.worker });
    const candidate = unvisited2x2PruneCandidate(grid, reached, visited);
    if (candidate === -1) break;
    squares[candidate] = 'wall';
    pruneDeadAlcoves(board, squares, visited);
  }
}

function findNextWallCandidate(
  board: SokobanBoard,
  squares: readonly SokobanSquare[],
  visited: ReadonlySet<number>
): {
  readonly total: number;
  readonly unused: number;
  readonly bestIndex: number;
} {
  const grid: GridShape = {
    width: board.width,
    height: board.height,
    squares,
  };
  const reached = reachableStandable({ ...grid, worker: board.worker });
  let unused = 0;
  let bestIndex = -1;
  let bestAdj = Number.POSITIVE_INFINITY;
  for (const index of reached) {
    if (visited.has(index)) continue;
    unused += 1;
    if (squares[index] !== 'floor') continue;
    const adj = standableNeighborCount(grid, reached, index);
    if (adj < bestAdj) {
      bestAdj = adj;
      bestIndex = index;
    }
  }
  return { total: reached.size, unused, bestIndex };
}

export function tightenSolvedSokobanBoard(
  board: SokobanBoard,
  moves: string,
  maxUnusedRatio = 0.1
): SokobanBoard | null {
  const analysis = analyzeSokobanSolution(board, moves);
  if (!analysis.valid || !analysis.allCratesMoved) return null;
  const squares = [...board.squares];
  pruneDeadAlcoves(board, squares, analysis.visited);
  closeOpen2x2Areas(board, squares, analysis.visited);

  for (let step = 0; step < squares.length; step += 1) {
    const candidate = findNextWallCandidate(board, squares, analysis.visited);
    if (
      candidate.total === 0 ||
      candidate.unused / candidate.total <= maxUnusedRatio ||
      candidate.bestIndex === -1
    )
      break;
    squares[candidate.bestIndex] = 'wall';
    pruneDeadAlcoves(board, squares, analysis.visited);
  }

  return cropSokobanWalls({ ...board, squares });
}

export function boxobanNotation(level: BoxobanLevel): string | null {
  const board = boardFromRows(level.rows);
  if (!board.valid) return null;
  const cropped = cropSokobanWalls(board.value);
  if (cropped === null) return null;
  const notation = writeSokobanNotation({ board: cropped, extensions: [] });
  return validateSokobanDefinition(notation).valid ? notation : null;
}

export function sokobanSolutionWins(
  definition: string,
  moves: string
): boolean {
  const board = validateSokobanDefinition(definition);
  if (!board.valid) return false;
  const start = initialSokobanPosition(board.value);
  if (!start.valid) return false;
  let position = start.value;
  for (const move of moves) {
    const direction = decodeSokobanAction(move);
    if (!direction.valid) return false;
    const next = applySokobanMove(board.value, position, direction.value);
    if (!next.valid) return false;
    position = next.value;
  }
  return sokobanComplete(board.value, position);
}

export type BoxobanScan = {
  readonly pool: number;

  readonly examine: number;

  readonly maxExpansions: number;

  readonly minPushes?: number;
};

export type BoxobanScanResult = {
  readonly solved: readonly SolvedBoxobanLevel[];
  readonly examined: number;
  readonly skipped: number;
};

function symmetryKeyOfTaken(item: string): string {
  if (item.startsWith('SK') || item.startsWith('{')) {
    const parsed = validateSokobanDefinition(item);
    if (parsed.valid) return sokobanSymmetryKey(parsed.value);
  }
  return item;
}

function passesQualityChecks(
  tightBoard: SokobanBoard,
  tightNotation: string,
  moves: string
): boolean {
  const info = analyzeSokobanSolution(tightBoard, moves);
  return (
    info.valid &&
    info.allCratesMoved &&
    info.unvisitedDeadAlcoves === 0 &&
    info.unvisitedOpen2x2 === 0 &&
    info.unusedRatio <= 0.1 &&
    sokobanSolutionWins(tightNotation, moves)
  );
}

function acceptTightenedLevel(
  board: SokobanBoard,
  candidate: {
    readonly number: number;
    readonly moves: string;
    readonly pushes: number;
  },
  seen: Set<string>
): SolvedBoxobanLevel | null {
  const tightBoard = tightenSolvedSokobanBoard(board, candidate.moves, 0.1);
  if (tightBoard === null) return null;
  const tightKey = sokobanSymmetryKey(tightBoard);
  if (seen.has(tightKey)) return null;
  const tightNotation = writeSokobanNotation({
    board: tightBoard,
    extensions: [],
  });
  if (!validateSokobanDefinition(tightNotation).valid) return null;
  if (!passesQualityChecks(tightBoard, tightNotation, candidate.moves))
    return null;

  seen.add(tightKey);
  return {
    number: candidate.number,
    board: tightNotation,
    solution: candidate.moves,
    pushes: candidate.pushes,
  };
}

function evaluateBoxobanCandidate(
  level: BoxobanLevel,
  scan: BoxobanScan,
  rawSeen: Set<string>,
  seen: Set<string>
): SolvedBoxobanLevel | null {
  const board = boxobanNotation(level);
  if (board === null || rawSeen.has(board)) return null;
  rawSeen.add(board);
  const decoded = validateSokobanDefinition(board);
  if (!decoded.valid) return null;
  const result = solveSokobanByPushes(decoded.value, {
    maxExpansions: scan.maxExpansions,
  });
  const minPushes = scan.minPushes ?? 1;
  if (result.status !== 'solved' || result.pushes < minPushes) return null;

  return acceptTightenedLevel(
    decoded.value,
    { number: level.number, moves: result.moves, pushes: result.pushes },
    seen
  );
}

export function scanBoxobanLevels(
  levels: readonly BoxobanLevel[],
  taken: ReadonlySet<string>,
  scan: BoxobanScan
): BoxobanScanResult {
  const solved: SolvedBoxobanLevel[] = [];
  const seen = new Set([...taken].map(symmetryKeyOfTaken));
  const rawSeen = new Set<string>();
  let examined = 0;
  for (const level of levels) {
    if (solved.length >= scan.pool || examined >= scan.examine) break;
    examined += 1;
    const candidate = evaluateBoxobanCandidate(level, scan, rawSeen, seen);
    if (candidate !== null) solved.push(candidate);
  }
  return { solved, examined, skipped: examined - solved.length };
}

export function spreadEvenly<T>(ranked: readonly T[], count: number): T[] {
  if (count >= ranked.length) return [...ranked];
  return Array.from({ length: count }, (_, index) =>
    present(
      ranked[Math.floor((index * ranked.length) / count)],
      'ranked[Math.floor((index * ranked.length) / count)]'
    )
  );
}

export function byDifficulty(
  a: SolvedBoxobanLevel,
  b: SolvedBoxobanLevel
): number {
  return (
    a.pushes - b.pushes ||
    a.solution.length - b.solution.length ||
    a.number - b.number
  );
}
