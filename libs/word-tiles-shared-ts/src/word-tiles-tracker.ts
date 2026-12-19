import { BOARD_SIZE, cellAt, cellName } from './word-tiles-board';
import { parseHand } from './word-tiles-hidden';
import { isOccupied } from './word-tiles-placement';
import type { WordTilesPosition } from './word-tiles-position';
import { BLANK, TILE_KINDS, type TileKind, tileOf } from './word-tiles-tiles';

export type UnseenLetterKind = 'vowel' | 'consonant' | 'blank';

export type UnseenLetterCount = {
  readonly symbol: string;
  readonly points: number;
  readonly remaining: number;
  readonly total: number;
  readonly kind: UnseenLetterKind;
};

export type UnseenSummary = {
  readonly unseenTotal: number;
  readonly bagCount: number;
  readonly opponentRackCount: number;
  readonly vowels: number;
  readonly consonants: number;
  readonly blanks: number;
  readonly letters: readonly UnseenLetterCount[];
};

export type BoardWordEntry = {
  readonly word: string;
  readonly start: string;
  readonly direction: 'across' | 'down';
  readonly length: number;
};

const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);

function kindOf(symbol: string): UnseenLetterKind {
  if (symbol === BLANK) return 'blank';
  return VOWELS.has(symbol) ? 'vowel' : 'consonant';
}

function subtractKnown(
  counts: Map<string, number>,
  board: string,
  viewerHand: string | null
): void {
  const subtract = (symbol: string): void => {
    const current = counts.get(symbol);
    if (current !== undefined && current > 0) counts.set(symbol, current - 1);
  };
  for (const cell of board) {
    if (cell !== '.') subtract(cell === cell.toUpperCase() ? cell : BLANK);
  }
  if (viewerHand === null) return;
  for (const id of parseHand(viewerHand) ?? []) {
    const tile = tileOf(id);
    if (tile !== null) subtract(tile.symbol);
  }
}

export function unseenTiles(
  position: Pick<WordTilesPosition, 'board' | 'bag'>,
  viewerHand: string | null,
  tileKinds: readonly TileKind[] = TILE_KINDS
): UnseenSummary {
  const counts = new Map<string, number>();
  for (const kind of tileKinds) counts.set(kind.symbol, kind.count);
  subtractKnown(counts, position.board, viewerHand);

  let unseenTotal = 0;
  let vowels = 0;
  let consonants = 0;
  let blanks = 0;

  const letters: UnseenLetterCount[] = tileKinds.map((kind) => {
    const remaining = counts.get(kind.symbol) ?? 0;
    const category = kindOf(kind.symbol);
    unseenTotal += remaining;
    if (category === 'vowel') vowels += remaining;
    else if (category === 'consonant') consonants += remaining;
    else blanks += remaining;
    return {
      symbol: kind.symbol,
      points: kind.points,
      remaining,
      total: kind.count,
      kind: category,
    };
  });

  const bagCount = Math.max(0, Math.min(position.bag, unseenTotal));
  const opponentRackCount = Math.max(0, unseenTotal - bagCount);

  return {
    unseenTotal,
    bagCount,
    opponentRackCount,
    vowels,
    consonants,
    blanks,
    letters,
  };
}

function squareLabel(row: number, col: number, size: number): string {
  return size === BOARD_SIZE
    ? cellName(cellAt(row, col) ?? 0)
    : `${String.fromCharCode(97 + col)}${row + 1}`;
}

function scanLineWords(
  board: string,
  size: number,
  fixed: number,
  direction: 'across' | 'down'
): BoardWordEntry[] {
  const found: BoardWordEntry[] = [];
  let word = '';
  let start = 0;
  const flush = (): void => {
    if (word.length >= 2) {
      const row = direction === 'across' ? fixed : start;
      const col = direction === 'across' ? start : fixed;
      found.push({
        word,
        start: squareLabel(row, col, size),
        direction,
        length: word.length,
      });
    }
    word = '';
  };
  for (let i = 0; i < size; i++) {
    const cell = direction === 'across' ? fixed * size + i : i * size + fixed;
    if (isOccupied(board, cell)) {
      if (word.length === 0) start = i;
      word += (board[cell] ?? '').toUpperCase();
    } else {
      flush();
    }
  }
  flush();
  return found;
}

export function extractBoardWords(
  board: string,
  size = Math.sqrt(board.length)
): readonly BoardWordEntry[] {
  const words: BoardWordEntry[] = [];
  for (const direction of ['across', 'down'] as const) {
    for (let fixed = 0; fixed < size; fixed++) {
      words.push(...scanLineWords(board, size, fixed, direction));
    }
  }
  return words;
}
