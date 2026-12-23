import {
  cellName,
  parseCell,
} from '@product/word-tiles-shared/word-tiles-board';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import type { LetterRules } from '@platform/game-board-ui-client/letters';
import {
  type Candidate,
  candidateSize,
  dropTile,
  moveDraftTile,
  pressCell,
  pressChangesCandidate,
  pressTile,
  swapRackTiles,
} from './word-tiles-candidate';
import {
  backspaceTypedTile,
  type TypingCursor,
  toggleCursorAt,
  typeLetterOnBoard,
} from './word-tiles-typing';

export type TypingBindings = {
  readonly cursor: () => TypingCursor | null;
  readonly setCursor: (cursor: TypingCursor | null) => void;
  readonly submit?: (() => void) | undefined;
};

type BoardKeyContext = {
  readonly event: KeyboardEvent;
  readonly cell: number;
  readonly current: Candidate;
  readonly update: (change: (value: Candidate) => Candidate) => void;
  readonly typing: TypingBindings;
};

function handleControlKey(ctx: BoardKeyContext): boolean {
  if (ctx.event.key === 'Escape') {
    if (ctx.typing.cursor() === null) return false;
    ctx.typing.setCursor(null);
    return true;
  }
  if (ctx.event.key === ' ') {
    const board = decodePosition(ctx.current.base)?.board ?? '';
    const next = toggleCursorAt(ctx.typing.cursor(), ctx.cell, board);
    if (next === ctx.typing.cursor()) return false;
    ctx.typing.setCursor(next);
    return true;
  }
  if (ctx.event.key === 'Backspace') {
    const result = backspaceTypedTile(ctx.current, ctx.typing.cursor());
    if (result === null) return false;
    ctx.update(() => result.candidate);
    ctx.typing.setCursor(result.cursor);
    return true;
  }
  return false;
}

function handleLetterKey(ctx: BoardKeyContext): boolean {
  if (!/^[a-z]$/i.test(ctx.event.key)) return false;
  const result = typeLetterOnBoard({
    candidate: ctx.current,
    cursor: ctx.typing.cursor(),
    focusedCell: ctx.cell,
    letter: ctx.event.key.toUpperCase(),
    preferBlank: ctx.event.shiftKey,
  });
  if (result === null) return false;
  ctx.update(() => result.candidate);
  ctx.typing.setCursor(result.cursor);
  return true;
}

function isShortcutOrComposition(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey || event.isComposing;
}

function handleBoardKey(args: {
  readonly event: KeyboardEvent;
  readonly cellId: string;
  readonly candidate: () => Candidate;
  readonly update: (change: (value: Candidate) => Candidate) => void;
  readonly typing: TypingBindings;
}): boolean {
  const { event, cellId, candidate, update, typing } = args;
  if (isShortcutOrComposition(event)) return false;
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return true;
  const cell = parseCell(cellId, candidateSize(candidate()));
  if (cell === null) return false;
  const ctx: BoardKeyContext = {
    event,
    cell,
    current: candidate(),
    update,
    typing,
  };
  if (handleControlKey(ctx)) return true;
  if (event.key === 'Enter' && typing.cursor() !== null && typing.submit) {
    typing.submit();
    return true;
  }
  return handleLetterKey(ctx);
}

export function letterRules(
  candidate: () => Candidate,
  editable: () => boolean,
  update: (change: (value: Candidate) => Candidate) => void,
  typing?: TypingBindings
): LetterRules {
  if (!editable()) return { mode: 'observe' };
  const select = (id: string) => update((c) => pressTile(c, Number(id)));
  if (candidate().exchange !== null) return { mode: 'exchange', select };
  const activeCursor = typing?.cursor() ?? null;
  return {
    mode: 'place',
    select,
    swap: (id, other) =>
      update((c) => swapRackTiles(c, Number(id), Number(other))),
    place: (id, square) => update((c) => dropTile(c, id, square)),
    move: (source, to) => update((c) => moveDraftTile(c, source, to)),
    eligible: (id) => {
      const cell = parseCell(id, candidateSize(candidate()));
      return cell !== null && pressChangesCandidate(candidate(), cell);
    },
    choose: (id) => {
      const cell = parseCell(id, candidateSize(candidate()));
      if (cell === null) return;
      const current = candidate();
      if (pressChangesCandidate(current, cell)) {
        update((c) => pressCell(c, cell));
        return;
      }
      if (typing && current.selected === null) {
        const board = decodePosition(current.base)?.board ?? '';
        typing.setCursor(toggleCursorAt(typing.cursor(), cell, board));
      }
    },
    cursor:
      activeCursor === null
        ? null
        : {
            cell: cellName(activeCursor.cell, candidateSize(candidate())),
            direction: activeCursor.direction,
          },
    onBoardKey: typing
      ? (event, cellId) =>
          handleBoardKey({ event, cellId, candidate, update, typing })
      : undefined,
  };
}
