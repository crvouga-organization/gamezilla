import { present } from '@pkgs/assert-root-shared-ts/present';
import { parseNumberlinkNotation } from './numberlink-notation';
import { allowsStep, forcedExit, hasCell, track } from './numberlink-terrain';
import {
  type Cell,
  cellKey,
  type EndpointPair,
  inBounds,
  type NumberlinkDefinition,
  type NumberlinkIssue,
  type NumberlinkPath,
  sameCell,
} from './numberlink-types';

type PathContext = {
  readonly definition: NumberlinkDefinition;
  readonly pair: EndpointPair;
  readonly endpoints: ReadonlyMap<string, string>;
  readonly occupied: Set<string>;
};

export function pathIssues(
  path: NumberlinkPath,
  ctx: PathContext
): NumberlinkIssue[] {
  const first = path.cells[0];
  const issues: NumberlinkIssue[] = [];
  if (
    first === undefined ||
    !ctx.pair.endpoints.some((cell) => sameCell(cell, first))
  )
    issues.push({
      code: 'start_at_endpoint',
      message: 'Start a path at one of its matching endpoints.',
      pairId: path.pairId,
    });
  const visited = new Set<string>();
  for (const [index, cell] of path.cells.entries()) {
    const code = invalidCell(path, index, ctx);
    if (code !== null) issues.push({ ...code, cell, pairId: path.pairId });
    if (hasCell(ctx.definition.bridges, cell) && visited.has(cellKey(cell)))
      issues.push({
        code: 'path_collision',
        message: 'Use each bridge once per pair.',
        cell,
      });
    visited.add(cellKey(cell));
    ctx.occupied.add(track(ctx.definition, cell, path.cells[index - 1]));
    if (
      index === path.cells.length - 1 &&
      forcedExit(ctx.definition, path.cells[index - 1], cell)
    )
      issues.push({
        code: 'missing_exit',
        message: 'Continue at the paired portal.',
        cell,
      });
  }
  return issues;
}

function invalidCell(
  path: NumberlinkPath,
  index: number,
  ctx: PathContext
): NumberlinkIssue | null {
  const cell = present(path.cells[index], 'path.cells[index]');
  if (!inBounds(ctx.definition, cell) || hasCell(ctx.definition.holes, cell))
    return { code: 'path_outside', message: 'Keep the path inside the board.' };
  if (ctx.occupied.has(track(ctx.definition, cell, path.cells[index - 1])))
    return {
      code: 'path_collision',
      message: 'A path cannot revisit a cell or share one with another path.',
    };
  const previous = path.cells[index - 1];
  if (
    previous !== undefined &&
    !allowsStep(ctx.definition, path.cells[index - 2], previous, cell)
  )
    return {
      code: 'path_gap',
      message:
        'Follow open edges, cross bridges straight and use paired portals.',
    };
  return endpointIssue(ctx.endpoints.get(cellKey(cell)), path, index);
}
function endpointIssue(
  endpoint: string | undefined,
  path: NumberlinkPath,
  index: number
): NumberlinkIssue | null {
  if (endpoint !== undefined && endpoint !== path.pairId)
    return {
      code: 'other_endpoint',
      message: 'This endpoint belongs to another pair.',
    };
  if (endpoint !== undefined && index > 0 && index !== path.cells.length - 1)
    return {
      code: 'past_endpoint',
      message: 'A path stops when it reaches its matching endpoint.',
    };
  return null;
}

export function endpointOwners(
  definition: NumberlinkDefinition
): Map<string, string> {
  return new Map(
    definition.pairs.flatMap((pair) =>
      pair.endpoints.map((cell) => [cellKey(cell), pair.id] as const)
    )
  );
}

export type NumberlinkGridQuality = {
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

const ORTHOGONAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function colorNeighbors(grid: GridRef, cell: Cell, letter: string): Cell[] {
  const out: Cell[] = [];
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

function nextPathNeighbor(neighbors: readonly Cell[], prev: Cell): Cell | null {
  for (const candidate of neighbors) {
    if (!sameCell(candidate, prev)) return candidate;
  }
  return null;
}

function validPairEndpoints(
  grid: GridRef,
  letter: string,
  endpoints: readonly [Cell, Cell]
): boolean {
  const [start, end] = endpoints;
  const manhattan = Math.abs(start.x - end.x) + Math.abs(start.y - end.y);
  if (manhattan <= 1) return false;
  return (
    grid.rows[start.y]?.[start.x] === letter &&
    grid.rows[end.y]?.[end.x] === letter
  );
}

function expectedDegree(cur: Cell, endpoints: readonly [Cell, Cell]): number {
  return sameCell(cur, endpoints[0]) || sameCell(cur, endpoints[1]) ? 1 : 2;
}

function stepTurn(step: number, prevDelta: Cell, nextDelta: Cell): number {
  if (step === 0) return 0;
  return nextDelta.x !== prevDelta.x || nextDelta.y !== prevDelta.y ? 1 : 0;
}

function inspectPairPath(
  grid: GridRef,
  letter: string,
  endpoints: readonly [Cell, Cell]
): PathStats | null {
  if (!validPairEndpoints(grid, letter, endpoints)) return null;
  const [start, end] = endpoints;
  const manhattan = Math.abs(start.x - end.x) + Math.abs(start.y - end.y);

  let prev: Cell = { x: -1, y: -1 };
  let cur: Cell = start;
  let prevDelta: Cell = { x: 0, y: 0 };
  let turns = 0;
  const maxSteps = grid.width * grid.height;

  for (let step = 0; step <= maxSteps; step += 1) {
    const neighbors = colorNeighbors(grid, cur, letter);
    if (neighbors.length !== expectedDegree(cur, endpoints)) return null;
    if (step > 0 && sameCell(cur, end))
      return { turns, detour: step - manhattan, visited: step + 1 };

    const next = nextPathNeighbor(neighbors, prev);
    if (!next) return null;
    const nextDelta: Cell = { x: next.x - cur.x, y: next.y - cur.y };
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

export function analyzeGridQuality(
  board: string,
  solution: string
): NumberlinkGridQuality {
  const parsed = parseNumberlinkNotation(board);
  if (!parsed.valid) return { clean: false, turns: 0, detour: 0, pairCount: 0 };
  const { width, height, pairs } = parsed.value;
  const rows = parseSolutionRows(solution, width, height);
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

  const area = width * height;
  const minTurns = area < 25 ? 3 : pairs.length;
  return {
    clean: covered === area && detour >= 2 && turns >= minTurns,
    turns,
    detour,
    pairCount: pairs.length,
  };
}
