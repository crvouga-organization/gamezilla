import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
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
};

const TERRAIN: Readonly<Record<SokobanSquare, TileBoardTile['terrain']>> = {
  wall: 'solid',
  floor: 'open',
  goal: 'open',
  outside: 'none',
};

export function cellOf(board: SokobanBoard, index: number): Cell {
  assert.positiveInteger(board.width, 'sokoban board width must be positive');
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

function buildWindowTerrain(
  board: SokobanBoard,
  words: Words,
  shown: BoardWindow,
  squareWord: (square: SokobanSquare) => string
): TileBoardTile[] {
  const cols = shown.columns;
  const rows = shown.rows;
  assert.positiveInteger(cols, 'sokoban window columns must be positive');
  assert.positiveInteger(rows, 'sokoban window rows must be positive');
  const cellCount = cols * rows;
  assert.inRange(
    cellCount,
    1,
    16_384,
    'sokoban window cell count must be bounded'
  );
  const terrain: TileBoardTile[] = [];
  for (let at = 0; at < cellCount; at += 1) {
    const index =
      (shown.top + Math.floor(at / cols)) * board.width +
      shown.left +
      (at % cols);
    const square = board.squares[index] ?? 'outside';
    terrain.push({
      terrain: TERRAIN[square],
      marked: square === 'goal',
      markArt: warehouseArt.goal,
      label: `${words.name(cellOf(board, index))}: ${squareWord(square)}`,
    });
  }
  return terrain;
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
  const terrain = buildWindowTerrain(board, words, shown, squareWord);
  const place = (word: string) => {
    const occupied: TileBoardTile[] = [];
    return (tiles: TileBoardTile[], cell: Cell) => {
      const index = indexInWindow(cell, shown);
      const base = terrain[index];
      if (!base) return;
      occupied[index] ??= { ...base, label: `${base.label}, ${word}` };
      tiles[index] = occupied[index];
    };
  };
  const placeWorker = place(words.worker());
  const placeCrate = place(words.crate());
  return (pieces: Pieces): readonly TileBoardTile[] => {
    const tiles = terrain.slice();
    for (const crate of pieces.crates) placeCrate(tiles, crate);
    if (pieces.worker) placeWorker(tiles, pieces.worker);
    return tiles;
  };
}

export function sokobanPieces(
  board: SokobanBoard,
  pieces: Pieces,
  deadlockedCrates?: ReadonlySet<number>
): readonly TileBoardPiece[] {
  const onGoal = (cell: Cell): boolean =>
    board.squares[cell.y * board.width + cell.x] === 'goal';
  return [
    ...pieces.crates.map((crate, index) => {
      const settled = onGoal(crate);
      const trapped = !settled && (deadlockedCrates?.has(index) ?? false);
      return {
        id: `crate-${index}`,
        column: crate.x,
        row: crate.y,
        glyph: settled ? '▣' : trapped ? '☒' : '▢',
        tone: settled ? ('settled' as const) : ('object' as const),
        art: trapped
          ? warehouseArt.trapped
          : settled
            ? warehouseArt.settled
            : warehouseArt.object,
      };
    }),
    ...(pieces.worker === null
      ? []
      : [
          {
            id: 'worker',
            column: pieces.worker.x,
            row: pieces.worker.y,
            glyph: '☻',
            tone: 'actor' as const,
            art: warehouseArt.actor,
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
