import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { replayPuzzleEvidence } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { witnessOf } from './numberlink-catalog-puzzle';
import {
  formatNumberlinkNotation,
  PAIR_LETTERS,
  parseNumberlinkNotation,
} from './numberlink-notation';
import { numberlinkPuzzleContent } from './numberlink-puzzle-content';
import { numberlinkSymmetryKey } from './numberlink-symmetry';

export type TsunagiLevel = {
  readonly layout: string;
  readonly answer: string;
};

export type ImportedLevel = {
  readonly board: string;
  readonly solution: string;
};

const LEVEL_ROW = /\[\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\]/gu;

export function parseTsunagiLevels(source: string): TsunagiLevel[] {
  return [...source.matchAll(LEVEL_ROW)].map((match) => ({
    layout: present(match[1], 'match[1]'),
    answer: present(match[2], 'match[2]'),
  }));
}

function letterMapOf(layout: string): Map<string, string> {
  const letters = new Map<string, string>();
  for (const cell of layout)
    if (cell !== '.' && !letters.has(cell))
      letters.set(cell, PAIR_LETTERS[letters.size] ?? '');
  return letters;
}

function relabel(
  text: string,
  letters: ReadonlyMap<string, string>
): string | null {
  let out = '';
  for (const cell of text) {
    const next = cell === '.' ? '.' : letters.get(cell);
    if (next === undefined || next === '') return null;
    out += next;
  }
  return out;
}

function rowsOf(text: string, size: number): string[] {
  assert.inRange(size, 0, 1000, 'tsunagi board size out of bounds');
  return Array.from({ length: size }, (_, y) =>
    text.slice(y * size, (y + 1) * size)
  );
}

function notationOfLayout(board: string, size: number): string | null {
  const runs = rowsOf(board, size).map((row) =>
    row.replace(/\.+/gu, (run) => String(run.length))
  );
  const notation = `NL1:${runs.join('/')}`;
  const parsed = parseNumberlinkNotation(notation);
  return parsed.valid && formatNumberlinkNotation(parsed.value) === notation
    ? notation
    : null;
}

export function importTsunagiLevel(
  size: number,
  level: TsunagiLevel
): ImportedLevel | null {
  const { layout, answer } = level;
  const cells = size * size;
  if (layout.length !== cells || answer.length !== cells) return null;
  if (!/^[A-Za-z.]+$/u.test(layout) || !/^[A-Za-z]+$/u.test(answer))
    return null;
  const letters = letterMapOf(layout);
  const board = relabel(layout, letters);
  const solved = relabel(answer, letters);
  if (board === null || solved === null) return null;
  const notation = notationOfLayout(board, size);
  if (notation === null) return null;
  return { board: notation, solution: rowsOf(solved, size).join('/') };
}

export function importedLevelSolves(level: ImportedLevel): boolean {
  const rules = numberlinkPuzzleContent.rules;
  if (!rules.validateDefinition(level.board).valid) return false;
  const replay = replayPuzzleEvidence(
    rules,
    level.board,
    witnessOf(level.board, level.solution)
  );
  return replay.valid && rules.complete(level.board, replay.evidence.state);
}

export function boardSymmetryKey(board: string): string | null {
  const parsed = parseNumberlinkNotation(board);
  return parsed.valid ? numberlinkSymmetryKey(parsed.value) : null;
}

export function spreadEvenly<T>(ranked: readonly T[], count: number): T[] {
  if (count <= 0) return [];
  if (count >= ranked.length) return [...ranked];
  assert.inRange(count, 1, 100_000, 'spreadEvenly count out of bounds');
  return Array.from({ length: count }, (_, index) => {
    assert.positiveInteger(count, 'spreadEvenly count must be positive');
    return present(
      ranked[Math.floor((index * ranked.length) / count)],
      'ranked[Math.floor((index * ranked.length) / count)]'
    );
  });
}

const BANNED_SPELLING =
  /(?<![0-9A-Za-z])[eE]2[eE](?![0-9a-f])|(?<=[a-z])E2[Ee](?![0-9a-z])/u;

export function spellsBannedWord(level: ImportedLevel): boolean {
  return (
    BANNED_SPELLING.test(level.board) || BANNED_SPELLING.test(level.solution)
  );
}

export type TsunagiQuality = {
  readonly clean: boolean;
  readonly turns: number;
  readonly detour: number;
  readonly pairCount: number;
};

type PathStats = {
  readonly turns: number;
  readonly detour: number;
  readonly visited: number;
};

type GridRef = {
  readonly rows: readonly string[];
  readonly width: number;
  readonly height: number;
};

type Point = {
  readonly x: number;
  readonly y: number;
};

const ORTHOGONAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

function colorNeighbors(grid: GridRef, cell: Point, letter: string): Point[] {
  const out: Point[] = [];
  for (const [dx, dy] of ORTHOGONAL) {
    const nx = cell.x + dx;
    const ny = cell.y + dy;
    if (
      nx >= 0 &&
      nx < grid.width &&
      ny >= 0 &&
      ny < grid.height &&
      grid.rows[ny]?.[nx] === letter
    ) {
      out.push({ x: nx, y: ny });
    }
  }
  return out;
}

function nextPathNeighbor(
  neighbors: readonly Point[],
  prev: Point
): Point | null {
  for (const candidate of neighbors) {
    if (!samePoint(candidate, prev)) return candidate;
  }
  return null;
}

function validPairEndpoints(
  grid: GridRef,
  letter: string,
  endpoints: readonly [Point, Point]
): boolean {
  const [start, end] = endpoints;
  const manhattan = Math.abs(start.x - end.x) + Math.abs(start.y - end.y);
  if (manhattan <= 1) return false;
  return (
    grid.rows[start.y]?.[start.x] === letter &&
    grid.rows[end.y]?.[end.x] === letter
  );
}

function expectedDegree(
  cur: Point,
  endpoints: readonly [Point, Point]
): number {
  return samePoint(cur, endpoints[0]) || samePoint(cur, endpoints[1]) ? 1 : 2;
}

function stepTurn(step: number, prevDelta: Point, nextDelta: Point): number {
  if (step === 0) return 0;
  return nextDelta.x !== prevDelta.x || nextDelta.y !== prevDelta.y ? 1 : 0;
}

function inspectPairPath(
  grid: GridRef,
  letter: string,
  endpoints: readonly [Point, Point]
): PathStats | null {
  if (!validPairEndpoints(grid, letter, endpoints)) return null;
  const [start, end] = endpoints;
  const manhattan = Math.abs(start.x - end.x) + Math.abs(start.y - end.y);

  let prev: Point = { x: -1, y: -1 };
  let cur: Point = start;
  let prevDelta: Point = { x: 0, y: 0 };
  let turns = 0;
  const maxSteps = grid.width * grid.height;

  for (let step = 0; step <= maxSteps; step += 1) {
    const neighbors = colorNeighbors(grid, cur, letter);
    if (neighbors.length !== expectedDegree(cur, endpoints)) return null;
    if (step > 0 && samePoint(cur, end))
      return { turns, detour: step - manhattan, visited: step + 1 };

    const next = nextPathNeighbor(neighbors, prev);
    if (!next) return null;
    const nextDelta: Point = { x: next.x - cur.x, y: next.y - cur.y };
    turns += stepTurn(step, prevDelta, nextDelta);
    prevDelta = nextDelta;
    prev = cur;
    cur = next;
  }
  return null;
}

function countBoardLetters(rows: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const ch of row) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  return counts;
}

function parseSolutionRows(
  solution: string,
  width: number,
  height: number
): readonly string[] | null {
  const rows = solution.split('/');
  if (rows.length !== height) return null;
  return rows.some((row) => row.length !== width) ? null : rows;
}

export function analyzeTsunagiQuality(level: ImportedLevel): TsunagiQuality {
  const parsed = parseNumberlinkNotation(level.board);
  if (!parsed.valid) return { clean: false, turns: 0, detour: 0, pairCount: 0 };
  const { width, height, pairs } = parsed.value;
  const rows = parseSolutionRows(level.solution, width, height);
  if (!rows)
    return { clean: false, turns: 0, detour: 0, pairCount: pairs.length };

  const grid: GridRef = { rows, width, height };
  const counts = countBoardLetters(rows);
  let turns = 0;
  let detour = 0;
  let covered = 0;
  for (const pair of pairs) {
    const stats = inspectPairPath(grid, pair.letter, pair.endpoints);
    if (stats === null || stats.visited !== counts.get(pair.letter))
      return { clean: false, turns: 0, detour: 0, pairCount: pairs.length };
    turns += stats.turns;
    detour += stats.detour;
    covered += stats.visited;
  }

  return {
    clean: covered === width * height && turns >= 2,
    turns,
    detour,
    pairCount: pairs.length,
  };
}

export type RankedTsunagiLevel = {
  readonly level: ImportedLevel;
  readonly quality: TsunagiQuality;
};

export function byTsunagiDifficulty(
  a: RankedTsunagiLevel,
  b: RankedTsunagiLevel
): number {
  return (
    a.quality.turns - b.quality.turns ||
    a.quality.detour - b.quality.detour ||
    a.quality.pairCount - b.quality.pairCount ||
    (a.level.board < b.level.board ? -1 : Number(a.level.board > b.level.board))
  );
}
