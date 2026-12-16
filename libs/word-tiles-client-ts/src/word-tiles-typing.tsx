import type { ProposedTile } from '@libs/word-tiles-shared-ts/word-tiles-action';
import {
  BOARD_SIZE,
  cellAt,
  cellColumn,
  cellRow,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import { isOccupied } from '@libs/word-tiles-shared-ts/word-tiles-placement';
import { decodePosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  isBlankTile,
  tileSymbol,
} from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { t } from '@lingui/core/macro';
import type { LiveLetterScore } from '@pkgs/game-board-ui-client-ts/letters';
import { type Candidate, pressCell, pressTile } from './word-tiles-candidate';
import type { WordTilesPreview } from './word-tiles-preview';

export type BoardCursor = {
  readonly cell: number;
  readonly direction: 'across' | 'down';
};

function stepCell(
  cell: number,
  direction: BoardCursor['direction']
): number | null {
  const row = cellRow(cell);
  const column = cellColumn(cell);
  return direction === 'across'
    ? cellAt(row, column + 1)
    : cellAt(row + 1, column);
}

function nextEmptyCell(
  board: string,
  placed: readonly ProposedTile[],
  start: number,
  direction: BoardCursor['direction']
): number | null {
  const tentative = new Set(placed.map((p) => p.cell));
  let current: number | null = start;
  for (let i = 0; i < BOARD_SIZE && current !== null; i++) {
    if (!isOccupied(board, current) && !tentative.has(current)) return current;
    current = stepCell(current, direction);
  }
  return null;
}

export function toggleBoardCursor(
  cursor: BoardCursor | null,
  board: string,
  placed: readonly ProposedTile[],
  cell: number
): BoardCursor | null {
  if (isOccupied(board, cell) || placed.some((p) => p.cell === cell))
    return cursor;
  if (cursor?.cell === cell)
    return {
      cell,
      direction: cursor.direction === 'across' ? 'down' : 'across',
    };
  return { cell, direction: cursor?.direction ?? 'across' };
}

function findUnplacedTile(
  candidate: Candidate,
  key: string
): {
  readonly tile: number;
  readonly assigned: string | null;
  readonly openPicker: boolean;
} | null {
  const placedIds = new Set(candidate.placed.map((p) => p.tile));
  const available = candidate.order.filter((id) => !placedIds.has(id));
  if (key === '?') {
    const blank = available.find((id) => isBlankTile(id));
    return blank === undefined
      ? null
      : { tile: blank, assigned: 'A', openPicker: true };
  }
  const exact = available.find((id) => tileSymbol(id) === key);
  if (exact !== undefined)
    return { tile: exact, assigned: null, openPicker: false };
  const blank = available.find((id) => isBlankTile(id));
  return blank === undefined
    ? null
    : { tile: blank, assigned: key, openPicker: false };
}

export function typeBoardKey(input: {
  readonly candidate: Candidate;
  readonly cursor: BoardCursor | null;
  readonly cell: number;
  readonly key: string;
}): {
  readonly candidate: Candidate;
  readonly cursor: BoardCursor | null;
  readonly focusCell: number | null;
} {
  const { candidate, cursor, cell, key } = input;
  const board = decodePosition(candidate.base)?.board;
  if (!board || candidate.exchange !== null || candidate.blankAt !== null)
    return { candidate, cursor, focusCell: null };
  const direction = cursor?.direction ?? 'across';
  const target = nextEmptyCell(
    board,
    candidate.placed,
    cursor?.cell ?? cell,
    direction
  );
  if (target === null) return { candidate, cursor, focusCell: null };
  const chosen = findUnplacedTile(candidate, key);
  if (chosen === null) return { candidate, cursor, focusCell: null };
  const nextCandidate = placeTypedTile(candidate, target, chosen);
  const nextStep = stepCell(target, direction);
  const nextCell =
    nextStep === null
      ? null
      : nextEmptyCell(board, nextCandidate.placed, nextStep, direction);
  const focusCell = nextCell ?? target;
  return {
    candidate: nextCandidate,
    cursor: { cell: focusCell, direction },
    focusCell,
  };
}

function placeTypedTile(
  candidate: Candidate,
  cell: number,
  chosen: {
    readonly tile: number;
    readonly assigned: string | null;
    readonly openPicker: boolean;
  }
): Candidate {
  const cleared =
    candidate.selected === null ? candidate : { ...candidate, selected: null };
  const next = pressCell(pressTile(cleared, chosen.tile), cell);
  if (next === cleared || chosen.assigned === null) return next;
  return {
    ...next,
    placed: next.placed.map((item) =>
      item.cell === cell ? { ...item, assigned: chosen.assigned } : item
    ),
    blankAt: chosen.openPicker ? cell : null,
  };
}

export function backspaceBoardKey(
  candidate: Candidate,
  cursor: BoardCursor | null
): {
  readonly candidate: Candidate;
  readonly cursor: BoardCursor | null;
  readonly focusCell: number | null;
} {
  const last = candidate.placed.at(-1);
  if (last === undefined || candidate.exchange !== null)
    return { candidate, cursor, focusCell: null };
  const next = pressCell(candidate, last.cell);
  return {
    candidate: next,
    cursor: { cell: last.cell, direction: cursor?.direction ?? 'across' },
    focusCell: last.cell,
  };
}

export function draftLiveScore(
  candidate: Candidate,
  preview: WordTilesPreview | null
): LiveLetterScore | null {
  if (
    candidate.placed.length === 0 ||
    candidate.exchange !== null ||
    candidate.blankAt !== null ||
    preview === null
  )
    return null;
  const anchor = Math.min(...candidate.placed.map((item) => item.cell));
  const row = cellRow(anchor);
  const column = cellColumn(anchor);
  if (preview.kind === 'score') {
    const words = preview.words.map((word) => word.word).join(' + ');
    const text =
      preview.checked && !preview.playable
        ? `${words} · ✕`
        : `${words} · +${preview.total}`;
    return { text, valid: preview.playable, row, column };
  }
  return preview.prompt
    ? null
    : { text: t`Check layout`, valid: false, row, column };
}
