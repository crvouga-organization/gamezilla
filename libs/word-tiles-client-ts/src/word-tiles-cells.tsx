import {
  type ProposedTile,
  parseAction,
} from '@libs/word-tiles-shared-ts/word-tiles-action';
import {
  bonusSquareAt,
  CELL_COUNT,
  CENTER_CELL,
  cellName,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import {
  EMPTY_BOARD,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  letterPoints,
  tileOf,
  tileSymbol,
} from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { t } from '@lingui/core/macro';
import {
  type Bonus,
  bonusMark,
  type HeldLetter,
  type LetterCell,
} from '@pkgs/game-board-ui-client-ts/letters';
import { createMemo } from 'solid-js';
import type { Candidate } from './word-tiles-candidate';
import type { BoardCursor } from './word-tiles-typing';

function squareName(square: Bonus): string {
  switch (square) {
    case 'DL':
      return t`double letter`;
    case 'TL':
      return t`triple letter`;
    case 'DW':
      return t`double word`;
    case 'TW':
      return t`triple word`;
    case 'start':
      return t`start, double word`;
  }
}

function squareTitle(square: Bonus): string {
  switch (square) {
    case 'DL':
      return t`Double letter`;
    case 'TL':
      return t`Triple letter`;
    case 'DW':
      return t`Double word`;
    case 'TW':
      return t`Triple word`;
    case 'start':
      return t`Start · Double word`;
  }
}

function squareOf(cell: number): Bonus | null {
  if (cell === CENTER_CELL) return 'start';
  return bonusSquareAt(cell);
}

type Shown = { readonly letter: string; readonly blank: boolean } | null;

function tileValue(shown: NonNullable<Shown>): number {
  return shown.blank ? 0 : letterPoints(shown.letter);
}

function cellLabel(
  cell: number,
  shown: Shown,
  state: LetterCell['state']
): string {
  const name = cellName(cell);
  const square = squareOf(cell);
  if (shown === null)
    return square === null
      ? t`${name}, empty`
      : `${bonusMark(square)}, ${t`${name}, ${squareName(square)}, empty`}`;
  const points = tileValue(shown);
  const letter = shown.letter;
  const kind =
    state === 'tentative'
      ? shown.blank
        ? t`your tentative blank as ${letter}`
        : t`your tentative tile`
      : shown.blank
        ? t`blank played as ${letter}`
        : t`committed`;
  return [`${letter} ${points}`, name, kind, state === 'recent' && t`last move`]
    .filter(Boolean)
    .join(', ');
}

function cellDetail(
  cell: number,
  shown: Shown,
  state: LetterCell['state']
): string {
  const name = cellName(cell);
  const square = squareOf(cell);
  if (shown === null)
    return square === null ? name : `${name} · ${squareTitle(square)}`;
  const tile = `${name} · ${shown.letter} ${tileValue(shown)}`;
  if (state === 'tentative') return `${tile} · ${t`Not played yet`}`;
  return shown.blank ? `${tile} · ${t`Blank`}` : tile;
}

export function boardCells(
  position: WordTilesPosition,
  candidate: Pick<Candidate, 'placed'>,
  editable: boolean,
  lastAction?: string | null
): readonly LetterCell[] {
  const action = lastAction ? parseAction(lastAction) : null;
  const recent = new Set(
    action?.kind === 'place' ? action.placed.map((tile) => tile.cell) : []
  );
  const view = { position, editable };
  return Array.from({ length: CELL_COUNT }, (_, cell) =>
    boardCell(
      view,
      cell,
      recent.has(cell),
      candidate.placed.find((p) => p.cell === cell)
    )
  );
}

export type DraftCellOptions = {
  readonly lastAction?: () => string | null | undefined;
  readonly suggested?: () => string | null | undefined;
  readonly cursor?: () => BoardCursor | null;
};

function suggestedSetOf(
  actionText: string | null | undefined
): ReadonlySet<number> {
  if (!actionText) return new Set();
  const parsed = parseAction(actionText);
  return new Set(
    parsed?.kind === 'place' ? parsed.placed.map((tile) => tile.cell) : []
  );
}

function decorateCell(
  cell: LetterCell,
  suggested: boolean,
  cursor: 'across' | 'down' | undefined
): LetterCell {
  return !suggested && cursor === undefined
    ? cell
    : {
        ...cell,
        ...(suggested ? { suggested: true } : {}),
        ...(cursor !== undefined ? { cursor } : {}),
      };
}

export function createDraftCells(
  position: () => WordTilesPosition,
  candidate: () => Candidate,
  editable: () => boolean,
  options?: (() => string | null | undefined) | DraftCellOptions
) {
  const lastAction =
    typeof options === 'function' ? options : options?.lastAction;
  const placed = createMemo(() => candidate().placed);
  const empty = createMemo(() => {
    const view = { position: { board: EMPTY_BOARD }, editable: editable() };
    return Array.from({ length: CELL_COUNT }, (_, index) =>
      boardCell(view, index, false)
    );
  });
  const base = createMemo(() => {
    const view = { position: position(), editable: editable() };
    const action = parseAction(lastAction?.() ?? '');
    const recent = new Set(
      action?.kind === 'place' ? action.placed.map((tile) => tile.cell) : []
    );
    return empty().map((cell, i) =>
      view.position.board[i] === '.' ? cell : boardCell(view, i, recent.has(i))
    );
  });
  return createMemo(() => {
    const tiles = placed();
    const suggested =
      typeof options === 'function'
        ? new Set<number>()
        : suggestedSetOf(options?.suggested?.());
    const cursor =
      typeof options === 'function' ? null : (options?.cursor?.() ?? null);
    if (!tiles.length && suggested.size === 0 && cursor === null) return base();
    const cells = base().slice();
    for (const tile of tiles) {
      if (cells[tile.cell]?.state === 'empty')
        cells[tile.cell] = boardCell(
          { position: position(), editable: editable() },
          tile.cell,
          false,
          tile
        );
    }
    return cells.map((cell, index) =>
      cell.state === 'empty'
        ? decorateCell(
            cell,
            suggested.has(index),
            cursor?.cell === index ? cursor.direction : undefined
          )
        : cell
    );
  });
}

function shownOf(
  committed: string,
  tentative: ProposedTile | undefined
): Shown {
  if (committed !== '.')
    return {
      letter: committed.toUpperCase(),
      blank: committed !== committed.toUpperCase(),
    };
  if (tentative === undefined) return null;
  return {
    letter: tentative.assigned ?? tileSymbol(tentative.tile),
    blank: tentative.assigned !== null,
  };
}

function stateOf(
  committed: string,
  tentative: ProposedTile | undefined,
  recent: boolean
): LetterCell['state'] {
  if (committed !== '.') return recent ? 'recent' : 'committed';
  return tentative !== undefined ? 'tentative' : 'empty';
}

function boardCell(
  view: { position: Pick<WordTilesPosition, 'board'>; editable: boolean },
  cell: number,
  recent: boolean,
  tentative?: ProposedTile
): LetterCell {
  const committed = view.position.board[cell] ?? '.';
  const shown = shownOf(committed, tentative);
  const state = stateOf(committed, tentative, recent);
  return {
    id: cellName(cell),
    letter: shown?.letter ?? '',
    points: shown === null ? null : tileValue(shown),
    square: squareOf(cell),
    state,
    label: cellLabel(cell, shown, state),
    detail: cellDetail(cell, shown, state),
    enabled: view.editable && committed === '.',
  };
}

export function rackTiles(
  candidate: Candidate,
  editable: boolean
): readonly HeldLetter[] {
  return candidate.order.flatMap((id) => {
    const tile = tileOf(id);
    if (tile === null) return [];
    const placed = candidate.placed.some((p) => p.tile === id);
    const selected =
      candidate.exchange?.includes(id) ?? candidate.selected === id;
    const letter = tile.symbol === '?' ? '' : tile.symbol;
    const points = tile.points;
    const name = letter === '' ? t`Blank` : letter;
    const state = placed
      ? t`return this tile from the board`
      : selected
        ? t`selected`
        : '';
    return [
      {
        id: String(id),
        letter,
        points,
        selected,
        placed,
        label: `${name}, ${t`${points} points`}${state === '' ? '' : `, ${state}`}`,
        enabled: editable,
      },
    ];
  });
}
