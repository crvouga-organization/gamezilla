import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { PlacedLetter, ProposedTile } from './word-tiles-action';
import { cellAt, neighbours } from './word-tiles-board';
import {
  boardIsEmpty,
  type Direction,
  isOccupied,
  scoreGeneratedLine,
} from './word-tiles-placement';
import { BLANK, tileOf } from './word-tiles-tiles';
import { ROOT_NODE, type WordTrie } from './word-tiles-trie';

export type GeneratedMove = {
  readonly tiles: readonly ProposedTile[];
  readonly placed: readonly PlacedLetter[];
  readonly score: number;
};

export type MoveSearch = {
  readonly moves: readonly GeneratedMove[];
  readonly complete: boolean;
};

type RackTiles = {
  readonly byLetter: number[][];
  readonly blanks: number[];
};

type Line = {
  readonly direction: Direction;
  readonly cells: readonly number[];
  readonly allowed: readonly (ReadonlySet<number> | null)[];
};

type Use = { readonly tile: number; readonly blank: boolean };

type Spent = { readonly letter: number; readonly use: Use };

type Search = {
  readonly ruleset?: string;
  readonly board: string;
  readonly trie: WordTrie;
  readonly rack: RackTiles;
  readonly anchors: ReadonlySet<number>;
  readonly found: Map<string, GeneratedMove>;
  remainingSteps: number;
  tasksInSlice: number;
  readonly maxMoves: number;
  readonly taskLimit: number;
};

type Path = {
  readonly line: Line;
  readonly tiles: ProposedTile[];
  readonly node: number;
  readonly index: number;
  readonly anchor: number;
};

type LeftTask = {
  readonly kind: 'left';
  readonly line: Line;
  readonly anchor: number;
  readonly node: number;
  readonly partial: readonly Spent[];
  readonly limit: number;
};

type Task =
  | { readonly kind: 'right'; readonly path: Path }
  | LeftTask
  | {
      readonly kind: 'place';
      readonly path: Path;
      readonly letter: number;
      readonly use: Use;
      readonly child: number;
    }
  | {
      readonly kind: 'spend';
      readonly left: LeftTask;
      readonly letter: number;
      readonly use: Use;
      readonly child: number;
    }
  | {
      readonly kind: 'release';
      readonly letter: number;
      readonly use: Use;
      readonly tiles: ProposedTile[] | null;
    };

const TASKS_PER_STEP = 160;
const TASKS_PER_SLICE = 2_000;

function letterIndex(letter: string): number {
  return letter.toUpperCase().charCodeAt(0) - 65;
}

function rackTiles(rack: readonly number[]): RackTiles {
  const byLetter: number[][] = Array.from({ length: 26 }, () => []);
  const blanks: number[] = [];
  for (const id of rack) {
    const tile = tileOf(id);
    if (tile === null) continue;
    if (tile.symbol === BLANK) blanks.push(id);
    else
      present(
        byLetter[letterIndex(tile.symbol)],
        'byLetter[letterIndex(tile.symbol)]'
      ).push(id);
  }
  return { byLetter, blanks };
}

function walk(trie: WordTrie, letters: string, from = ROOT_NODE): number {
  let node = from;
  for (const letter of letters) {
    if (node === -1) return -1;
    node = trie.child(node, letterIndex(letter));
  }
  return node;
}

function runLetters(board: string, cells: readonly number[]): string {
  return cells
    .map((cell) => present(board[cell], 'board[cell]').toUpperCase())
    .join('');
}

function crossCheck(
  search: Pick<Search, 'board' | 'trie'>,
  cell: number,
  step: readonly [number, number]
): ReadonlySet<number> | null {
  const { board, trie } = search;
  const size = Math.sqrt(board.length);
  assert.positiveInteger(
    size,
    'word tiles board dimension must be a positive integer'
  );
  const row = Math.floor(cell / size);
  const column = cell % size;
  const run = (sign: number): number[] => {
    const cells: number[] = [];
    for (let n = 1; n < size; n++) {
      const c = cellAt(
        row + step[0] * n * sign,
        column + step[1] * n * sign,
        size
      );
      if (c === null || !isOccupied(board, c)) break;
      cells.push(c);
    }
    return cells;
  };
  const before = run(-1).reverse();
  const after = run(1);
  if (before.length === 0 && after.length === 0) return null;
  const prefix = walk(trie, runLetters(board, before));
  const allowed = new Set<number>();
  if (prefix === -1) return allowed;
  const suffix = runLetters(board, after);
  trie.forEachChild(prefix, (letter, child) => {
    const end = walk(trie, suffix, child);
    if (end !== -1 && trie.terminal(end)) allowed.add(letter);
  });
  return allowed;
}

const MAX_BOARD_DIMENSION = 21;

function lineCells(size: number, direction: Direction, line: number): number[] {
  assert.inRange(
    size,
    1,
    MAX_BOARD_DIMENSION,
    'word tiles board dimension must be within supported bounds'
  );
  return Array.from({ length: size }, (_, i) =>
    direction === 'across' ? line * size + i : i * size + line
  );
}

function boardLines(size: number) {
  assert.inRange(
    size,
    1,
    MAX_BOARD_DIMENSION,
    'word tiles board dimension must be within supported bounds'
  );
  const lines: { readonly direction: Direction; readonly cells: number[] }[] =
    [];
  for (const direction of ['across', 'down'] as const) {
    for (let line = 0; line < size; line++) {
      lines.push({ direction, cells: lineCells(size, direction, line) });
    }
  }
  return lines;
}

function* searchLines(search: Search): Generator<void> {
  for (const { direction, cells } of boardLines(
    Math.sqrt(search.board.length)
  )) {
    if (search.remainingSteps <= 0) return;
    if (!cells.some((cell) => search.anchors.has(cell))) continue;
    const perpendicular: readonly [number, number] =
      direction === 'across' ? [1, 0] : [0, 1];
    const line: Line = {
      direction,
      cells,
      allowed: cells.map((cell) =>
        isOccupied(search.board, cell)
          ? null
          : crossCheck(search, cell, perpendicular)
      ),
    };
    for (const [index, cell] of cells.entries()) {
      if (search.remainingSteps <= 0) return;
      if (search.anchors.has(cell)) yield* searchAnchor(search, line, index);
    }
  }
}

function isAnchor(board: string, cell: number): boolean {
  if (isOccupied(board, cell)) return false;
  return neighbours(cell, Math.sqrt(board.length)).some((c) =>
    isOccupied(board, c)
  );
}

function record(search: Search, path: Path): void {
  const { tiles } = path;
  const placed = tiles.map(
    (t): PlacedLetter => ({
      cell: t.cell,
      letter: t.assigned ?? present(tileOf(t.tile), 'tileOf(t.tile)').symbol,
      blank: t.assigned !== null,
    })
  );
  const key = placed
    .map((p) => `${p.cell}${p.blank ? p.letter.toLowerCase() : p.letter}`)
    .join('.');
  if (search.found.has(key)) return;
  const evaluation = scoreGeneratedLine(
    search.board,
    placed,
    path.line.direction,
    search.ruleset
  );
  if (!evaluation.ok) return;
  search.found.set(key, {
    tiles: [...tiles],
    placed,
    score: evaluation.score.total,
  });
  if (search.found.size >= search.maxMoves) search.remainingSteps = 0;
}

function canSpend(rack: RackTiles, letter: number): boolean {
  return (
    present(rack.byLetter[letter], 'rack.byLetter[letter]').length > 0 ||
    rack.blanks.length > 0
  );
}

function spendOptions(rack: RackTiles, letter: number): Use[] {
  const real = present(rack.byLetter[letter], 'rack.byLetter[letter]');
  const options: Use[] = [];
  if (real.length > 0)
    options.push({ tile: present(real.at(-1), 'real.at(-1)'), blank: false });
  if (rack.blanks.length > 0)
    options.push({
      tile: present(rack.blanks.at(-1), 'rack.blanks.at(-1)'),
      blank: true,
    });
  return options;
}

function removeFromRack(rack: RackTiles, letter: number, use: Use): void {
  if (use.blank) rack.blanks.pop();
  else present(rack.byLetter[letter], 'rack.byLetter[letter]').pop();
}

function returnToRack(rack: RackTiles, letter: number, use: Use): void {
  if (use.blank) rack.blanks.push(use.tile);
  else present(rack.byLetter[letter], 'rack.byLetter[letter]').push(use.tile);
}

function placeAt(
  line: Line,
  index: number,
  letter: number,
  use: Use
): ProposedTile {
  return {
    cell: present(line.cells[index], 'line.cells[index]'),
    tile: use.tile,
    assigned: use.blank ? String.fromCharCode(65 + letter) : null,
  };
}

function advance({ line, tiles, index, anchor }: Path, node: number): Path {
  return { line, tiles, node, index: index + 1, anchor };
}

function endsWordHere(search: Search, path: Path): boolean {
  return (
    path.index > path.anchor &&
    path.tiles.length > 0 &&
    search.trie.terminal(path.node)
  );
}

function passThroughTile(search: Search, path: Path, cell: number): Task[] {
  const next = search.trie.child(
    path.node,
    letterIndex(present(search.board[cell], 'search.board[cell]'))
  );
  return next === -1 ? [] : [{ kind: 'right', path: advance(path, next) }];
}

function placeTiles(search: Search, path: Path): Task[] {
  const allowed = path.line.allowed[path.index];
  const tasks: Task[] = [];
  search.trie.forEachChild(path.node, (letter, child) => {
    if (!canSpend(search.rack, letter)) return;
    if (allowed !== null && allowed !== undefined && !allowed.has(letter))
      return;
    for (const use of spendOptions(search.rack, letter))
      tasks.push({ kind: 'place', path, letter, use, child });
  });
  return tasks;
}

function runRight(search: Search, path: Path): Task[] {
  if (search.remainingSteps-- <= 0) return [];
  const cell = path.line.cells[path.index];
  const filled = cell !== undefined && isOccupied(search.board, cell);
  if (!filled && endsWordHere(search, path)) record(search, path);
  if (cell === undefined) return [];
  return filled
    ? passThroughTile(search, path, cell)
    : placeTiles(search, path);
}

function leftSpends(search: Search, task: LeftTask): Task[] {
  const tasks: Task[] = [];
  search.trie.forEachChild(task.node, (letter, child) => {
    if (!canSpend(search.rack, letter)) return;
    for (const use of spendOptions(search.rack, letter))
      tasks.push({ kind: 'spend', left: task, letter, use, child });
  });
  return tasks;
}

function runLeft(search: Search, task: LeftTask): Task[] {
  if (search.remainingSteps-- <= 0) return [];
  const { line, anchor, node, partial, limit } = task;
  const tiles = partial.map((spent, i) =>
    placeAt(line, anchor - partial.length + i, spent.letter, spent.use)
  );
  const extend: Task = {
    kind: 'right',
    path: { line, tiles, node, index: anchor, anchor },
  };
  return limit === 0 ? [extend] : [extend, ...leftSpends(search, task)];
}

function runPlace(
  search: Search,
  task: Extract<Task, { kind: 'place' }>
): Task[] {
  const { path, letter, use, child } = task;
  removeFromRack(search.rack, letter, use);
  path.tiles.push(placeAt(path.line, path.index, letter, use));
  return [
    { kind: 'right', path: advance(path, child) },
    { kind: 'release', letter, use, tiles: path.tiles },
  ];
}

function runSpend(
  search: Search,
  task: Extract<Task, { kind: 'spend' }>
): Task[] {
  const { left, letter, use, child } = task;
  removeFromRack(search.rack, letter, use);
  return [
    {
      ...left,
      node: child,
      partial: [...left.partial, { letter, use }],
      limit: left.limit - 1,
    },
    { kind: 'release', letter, use, tiles: null },
  ];
}

function runRelease(
  search: Search,
  task: Extract<Task, { kind: 'release' }>
): Task[] {
  task.tiles?.pop();
  returnToRack(search.rack, task.letter, task.use);
  return [];
}

function runTask(search: Search, task: Task): Task[] {
  switch (task.kind) {
    case 'right':
      return runRight(search, task.path);
    case 'left':
      return runLeft(search, task);
    case 'place':
      return runPlace(search, task);
    case 'spend':
      return runSpend(search, task);
    case 'release':
      return runRelease(search, task);
  }
}

function* runTasks(search: Search, roots: readonly Task[]): Generator<void> {
  const pending = [...roots].reverse();
  for (let step = 0; step < search.taskLimit && pending.length > 0; step++) {
    if (++search.tasksInSlice >= TASKS_PER_SLICE) {
      search.tasksInSlice = 0;
      yield;
    }
    const task = pending.pop();
    const next = runTask(search, present(task, 'pending task'));
    for (let at = next.length - 1; at >= 0; at--)
      pending.push(present(next[at], 'next[at]'));
  }
}

function occupiedRunStart(
  board: string,
  cells: readonly number[],
  anchor: number
): number {
  let length = 0;
  for (let distance = 1; distance <= anchor; distance++) {
    const cell = present(cells[anchor - distance], 'cells[anchor - distance]');
    if (!isOccupied(board, cell)) break;
    length = distance;
  }
  return anchor - length;
}

function openRunLength(search: Search, line: Line, anchor: number): number {
  let length = 0;
  for (let distance = 1; distance <= anchor; distance++) {
    const cell = present(
      line.cells[anchor - distance],
      'line.cells[anchor - distance]'
    );
    if (isOccupied(search.board, cell) || search.anchors.has(cell)) break;
    length = distance;
  }
  return length;
}

function* searchAnchor(
  search: Search,
  line: Line,
  anchor: number
): Generator<void> {
  const { board } = search;
  const left = line.cells[anchor - 1];
  if (left !== undefined && isOccupied(board, left)) {
    const start = occupiedRunStart(board, line.cells, anchor);
    const prefix = runLetters(board, line.cells.slice(start, anchor));
    const node = walk(search.trie, prefix);
    if (node !== -1)
      yield* runTasks(search, [
        {
          kind: 'right',
          path: { line, tiles: [], node, index: anchor, anchor },
        },
      ]);
    return;
  }
  const limit = openRunLength(search, line, anchor);
  yield* runTasks(search, [
    { kind: 'left', line, anchor, node: ROOT_NODE, partial: [], limit },
  ]);
}

export type MoveSearchInput = {
  readonly ruleset?: string;
  readonly board: string;
  readonly rack: readonly number[];
  readonly trie: WordTrie;
  readonly budget: number;
  readonly maxMoves?: number;
};

export type SlicedMoveSearch = {
  readonly think: () => boolean;
  readonly result: () => MoveSearch;
};

const NOTHING_FOUND: MoveSearch = { moves: [], complete: false };

type OpenSearch = {
  readonly slices: Generator<void>;
  readonly result: () => MoveSearch;
};

function openSearch(input: MoveSearchInput): OpenSearch | null {
  const maxMoves = input.maxMoves ?? Number.POSITIVE_INFINITY;
  if (!(input.budget > 0 && maxMoves > 0)) return null;
  const search: Search = {
    board: input.board,
    ruleset: input.ruleset ?? 'r1',
    trie: input.trie,
    rack: rackTiles(input.rack),
    anchors: new Set(
      boardIsEmpty(input.board)
        ? [Math.floor(input.board.length / 2)]
        : Array.from({ length: input.board.length }, (_, cell) => cell).filter(
            (cell) => isAnchor(input.board, cell)
          )
    ),
    found: new Map(),
    remainingSteps: input.budget,
    tasksInSlice: 0,
    maxMoves,
    taskLimit: (Math.ceil(input.budget) + 1) * TASKS_PER_STEP,
  };
  return {
    slices: searchLines(search),
    result: () => ({
      moves: [...search.found.values()],
      complete: search.remainingSteps > 0,
    }),
  };
}

export function searchMoves(input: MoveSearchInput): SlicedMoveSearch {
  const search = openSearch(input);
  return {
    think: () => search === null || search.slices.next().done === true,
    result: () => search?.result() ?? NOTHING_FOUND,
  };
}

export function generateMoves(input: MoveSearchInput): MoveSearch {
  const search = openSearch(input);
  if (search === null) return NOTHING_FOUND;
  Array.from(search.slices);
  return search.result();
}
