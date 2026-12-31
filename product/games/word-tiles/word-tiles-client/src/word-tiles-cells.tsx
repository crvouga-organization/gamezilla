import { t } from '@lingui/core/macro';
import {
  type Bonus,
  bonusMark,
  type HeldLetter,
  type LetterCell,
} from '@product/game-board-ui-client/letters';
import {
  type ProposedTile,
  parseAction,
} from '@product/word-tiles-shared/word-tiles-action';
import {
  bonusSquareAt,
  cellName,
} from '@product/word-tiles-shared/word-tiles-board';
import type { WordTilesPosition } from '@product/word-tiles-shared/word-tiles-position';
import {
  letterPoints,
  tileOf,
  tileSymbol,
} from '@product/word-tiles-shared/word-tiles-tiles';
import { createMemo } from 'solid-js';
import type { Candidate } from './word-tiles-candidate';
import { pointsText } from './word-tiles-counts';

export function squareName(square: Bonus): string {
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

function squareOf(cell: number, size: number, ruleset: string): Bonus | null {
  if (cell === Math.floor((size * size) / 2)) return 'start';
  return bonusSquareAt(cell, size, ruleset);
}

type Shown = { readonly letter: string; readonly blank: boolean } | null;

function tileValue(shown: NonNullable<Shown>): number {
  return shown.blank ? 0 : letterPoints(shown.letter);
}

function cellLabel(
  name: string,
  square: Bonus | null,
  shown: Shown,
  state: LetterCell['state']
): string {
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
  name: string,
  square: Bonus | null,
  shown: Shown,
  state: LetterCell['state']
): string {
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
  return Array.from({ length: position.board.length }, (_, cell) =>
    boardCell(
      view,
      cell,
      recent.has(cell),
      candidate.placed.find((p) => p.cell === cell)
    )
  );
}

export function createDraftCells(
  position: () => WordTilesPosition,
  candidate: () => Candidate,
  editable: () => boolean,
  lastAction?: () => string | null | undefined
) {
  const placed = createMemo(() => candidate().placed);
  const empty = createMemo(() => {
    const view = {
      position: {
        board: '.'.repeat(position().board.length),
        ruleset: position().ruleset,
      },
      editable: editable(),
    };
    return Array.from({ length: view.position.board.length }, (_, index) =>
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
    if (!tiles.length) return base();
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
    return cells;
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
  view: {
    position: Pick<WordTilesPosition, 'board' | 'ruleset'>;
    editable: boolean;
  },
  cell: number,
  recent: boolean,
  tentative?: ProposedTile
): LetterCell {
  const size = Math.sqrt(view.position.board.length);
  const name = cellName(cell, size);
  const square = squareOf(cell, size, view.position.ruleset);
  const committed = view.position.board[cell] ?? '.';
  const shown = shownOf(committed, tentative);
  const state = stateOf(committed, tentative, recent);
  return {
    id: name,
    letter: shown?.letter ?? '',
    points: shown === null ? null : tileValue(shown),
    square,
    state,
    label: cellLabel(name, square, shown, state),
    detail: cellDetail(name, square, shown, state),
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
        label: `${name}, ${pointsText(points)}${state === '' ? '' : `, ${state}`}`,
        enabled: editable,
      },
    ];
  });
}
