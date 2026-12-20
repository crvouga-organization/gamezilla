import {
  cellAt,
  cellColumn,
  cellRow,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import {
  type Direction,
  isOccupied,
} from '@libs/word-tiles-shared-ts/word-tiles-placement';
import { decodePosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import { BLANK, tileOf } from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import {
  type Candidate,
  isPlaced,
  placeTileAt,
  pressCell,
} from './word-tiles-candidate';

export type TypingCursor = {
  readonly cell: number;
  readonly direction: Direction;
};

function isCellTaken(
  board: string,
  candidate: Candidate,
  cell: number
): boolean {
  return (
    isOccupied(board, cell) || candidate.placed.some((p) => p.cell === cell)
  );
}

export function nextOpenCell(args: {
  readonly from: number;
  readonly direction: Direction;
  readonly board: string;
  readonly candidate: Candidate;
  readonly size?: number;
}): number | null {
  const size = args.size ?? Math.sqrt(args.board.length);
  const dr = args.direction === 'down' ? 1 : 0;
  const dc = args.direction === 'across' ? 1 : 0;
  const startRow = cellRow(args.from, size);
  const startCol = cellColumn(args.from, size);
  for (let step = 1; step < size; step++) {
    const next = cellAt(startRow + dr * step, startCol + dc * step, size);
    if (next === null) return null;
    if (!isCellTaken(args.board, args.candidate, next)) return next;
  }
  return null;
}

export function toggleCursorAt(
  current: TypingCursor | null,
  cell: number,
  board: string
): TypingCursor | null {
  if (board === '' || isOccupied(board, cell)) return current;
  if (current?.cell === cell) {
    return {
      cell,
      direction: current.direction === 'across' ? 'down' : 'across',
    };
  }
  return { cell, direction: current?.direction ?? 'across' };
}

function findMatchingRackTile(
  candidate: Candidate,
  letter: string,
  preferBlank: boolean
): { readonly tile: number; readonly assigned: string | null } | null {
  const available = candidate.order.filter((id) => !isPlaced(candidate, id));
  const exact = available.find((id) => tileOf(id)?.symbol === letter);
  const blank = available.find((id) => tileOf(id)?.symbol === BLANK);
  if (preferBlank && blank !== undefined)
    return { tile: blank, assigned: letter };
  if (exact !== undefined) return { tile: exact, assigned: null };
  if (blank !== undefined) return { tile: blank, assigned: letter };
  return null;
}

function typingBoard(candidate: Candidate, letter: string): string | null {
  const board = decodePosition(candidate.base)?.board ?? '';
  if (
    board === '' ||
    candidate.blankAt !== null ||
    candidate.exchange !== null ||
    !/^[A-Z]$/.test(letter)
  )
    return null;
  return board;
}

export function typeLetterOnBoard(args: {
  readonly candidate: Candidate;
  readonly cursor: TypingCursor | null;
  readonly focusedCell: number;
  readonly letter: string;
  readonly preferBlank: boolean;
}): {
  readonly candidate: Candidate;
  readonly cursor: TypingCursor | null;
} | null {
  const { candidate, focusedCell, letter, preferBlank } = args;
  const board = typingBoard(candidate, letter);
  if (board === null) return null;

  const active: TypingCursor = args.cursor ?? {
    cell: focusedCell,
    direction: 'across',
  };
  const target = isCellTaken(board, candidate, active.cell)
    ? nextOpenCell({
        from: active.cell,
        direction: active.direction,
        board,
        candidate,
      })
    : active.cell;
  if (target === null) return null;

  const match = findMatchingRackTile(candidate, letter, preferBlank);
  if (match === null) return null;

  const nextCandidate = placeTileAt(
    candidate,
    target,
    match.tile,
    match.assigned
  );
  if (nextCandidate === candidate) return null;

  const nextCell = nextOpenCell({
    from: target,
    direction: active.direction,
    board,
    candidate: nextCandidate,
  });
  return {
    candidate: nextCandidate,
    cursor: { cell: nextCell ?? target, direction: active.direction },
  };
}

export function backspaceTypedTile(
  candidate: Candidate,
  cursor: TypingCursor | null
): {
  readonly candidate: Candidate;
  readonly cursor: TypingCursor | null;
} | null {
  const last = candidate.placed.at(-1);
  if (last === undefined) return null;
  const nextCandidate = pressCell(candidate, last.cell);
  if (nextCandidate === candidate) return null;
  return {
    candidate: nextCandidate,
    cursor: { cell: last.cell, direction: cursor?.direction ?? 'across' },
  };
}
