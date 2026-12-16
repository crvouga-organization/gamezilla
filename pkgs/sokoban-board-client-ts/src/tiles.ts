import type {
  TileBoardDirection,
  TileBoardPiece,
  TileBoardTile,
} from '@pkgs/game-board-ui-client-ts/tile-board';
import { warehouseArt } from './piece';
export type Cell = { readonly x: number; readonly y: number };
export type SokobanSquare = 'wall' | 'floor' | 'goal' | 'outside';
export type SokobanBoard = Pieces & {
  readonly width: number;
  readonly height: number;
  readonly squares: readonly SokobanSquare[];
};
export type SokobanPosition = {
  readonly worker: Cell;
  readonly crates: readonly Cell[];
};
export type Words = {
  readonly name: (cell: Cell) => string;
  readonly worker: () => string;
  readonly crate: () => string;
  readonly square: (square: SokobanSquare) => string;
};
export function sameCell(a: Cell, b: Cell) {
  return a.x === b.x && a.y === b.y;
}
type Pieces = {
  readonly worker: Cell | null;
  readonly crates: readonly Cell[];
  readonly facing?: TileBoardDirection | undefined;
};

const TERRAIN: Readonly<Record<SokobanSquare, TileBoardTile['terrain']>> = {
  wall: 'solid',
  floor: 'open',
  goal: 'open',
  outside: 'none',
};

export function cellOf(board: SokobanBoard, index: number): Cell {
  return { x: index % board.width, y: Math.floor(index / board.width) };
}

export function squareLabel(
  board: SokobanBoard,
  pieces: Pieces,
  index: number,
  words: Words
): string {
  const cell = cellOf(board, index);
  const square = board.squares[index] ?? 'outside';
  const piece =
    pieces.worker !== null && sameCell(pieces.worker, cell)
      ? `, ${words.worker()}`
      : pieces.crates.some((crate) => sameCell(crate, cell))
        ? `, ${words.crate()}`
        : '';
  return `${words.name(cell)}: ${words.square(square)}${piece}`;
}

export type BoardWindow = {
  readonly left: number;
  readonly top: number;
  readonly columns: number;
  readonly rows: number;
};

export function indexInWindow(cell: Cell, shown: BoardWindow): number {
  const x = cell.x - shown.left;
  const y = cell.y - shown.top;
  if (x < 0 || y < 0 || x >= shown.columns || y >= shown.rows) return -1;
  return y * shown.columns + x;
}

function cratePlacer(
  terrain: readonly TileBoardTile[],
  shown: BoardWindow,
  word: string
) {
  const occupied: TileBoardTile[] = [];
  return (tiles: TileBoardTile[], cell: Cell) => {
    const index = indexInWindow(cell, shown);
    const base = terrain[index];
    if (!base) return;
    occupied[index] ??= { ...base, label: `${base.label}, ${word}` };
    tiles[index] = occupied[index];
  };
}

function workerPlacer(
  terrain: readonly TileBoardTile[],
  shown: BoardWindow,
  word: string
) {
  const occupied: TileBoardTile[] = [];
  return (tiles: TileBoardTile[], cell: Cell, facing?: TileBoardDirection) => {
    const index = indexInWindow(cell, shown);
    const base = terrain[index];
    if (!base) return;
    const cached = occupied[index];
    if (cached !== undefined && cached.facing === facing) {
      tiles[index] = cached;
      return;
    }
    const next: TileBoardTile =
      facing === undefined
        ? { ...base, label: `${base.label}, ${word}` }
        : { ...base, label: `${base.label}, ${word}`, facing };
    occupied[index] = next;
    tiles[index] = next;
  };
}

export function createSokobanTiles(
  board: SokobanBoard,
  words: Words,
  shown: BoardWindow = {
    left: 0,
    top: 0,
    columns: board.width,
    rows: board.height,
  }
) {
  const squareWords = new Map<SokobanSquare, string>();
  const squareWord = (square: SokobanSquare): string => {
    const known = squareWords.get(square);
    if (known !== undefined) return known;
    const word = words.square(square);
    squareWords.set(square, word);
    return word;
  };
  const terrain = Array.from(
    { length: shown.columns * shown.rows },
    (_, at) => {
      const index =
        (shown.top + Math.floor(at / shown.columns)) * board.width +
        shown.left +
        (at % shown.columns);
      const square = board.squares[index] ?? 'outside';
      return {
        terrain: TERRAIN[square],
        marked: square === 'goal',
        markArt: warehouseArt.goal,
        label: `${words.name(cellOf(board, index))}: ${squareWord(square)}`,
      };
    }
  );
  const placeCrate = cratePlacer(terrain, shown, words.crate());
  const placeWorker = workerPlacer(terrain, shown, words.worker());
  return (pieces: Pieces): readonly TileBoardTile[] => {
    const tiles = terrain.slice();
    for (const crate of pieces.crates) placeCrate(tiles, crate);
    if (pieces.worker) placeWorker(tiles, pieces.worker, pieces.facing);
    return tiles;
  };
}

export function sokobanPieces(
  board: SokobanBoard,
  pieces: Pieces
): readonly TileBoardPiece[] {
  const onGoal = (cell: Cell): boolean =>
    board.squares[cell.y * board.width + cell.x] === 'goal';
  return [
    ...pieces.crates.map((crate, index) => ({
      id: `crate-${index}`,
      column: crate.x,
      row: crate.y,
      glyph: onGoal(crate) ? '▣' : '▢',
      tone: onGoal(crate) ? ('settled' as const) : ('object' as const),
    })),
    ...(pieces.worker === null
      ? []
      : [
          {
            id: 'worker',
            column: pieces.worker.x,
            row: pieces.worker.y,
            glyph: '☻',
            tone: 'actor' as const,
          },
        ]),
  ];
}

export function followAxis(
  previous: number | undefined,
  size: number,
  extent: number,
  worker: number
): number {
  const clamp = (start: number) => Math.max(0, Math.min(extent - size, start));
  const centred = clamp(worker - Math.floor(size / 2));
  if (previous === undefined) return centred;
  const start = clamp(previous);
  const nearStart = worker < start + 1 && start > 0;
  const nearEnd = worker > start + size - 2 && start < extent - size;
  const outside = worker < start || worker >= start + size;
  return outside || nearStart || nearEnd ? centred : start;
}
