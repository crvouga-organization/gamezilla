import {
  cellName,
  parseCell,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import { decodePosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import type { LetterRules } from '@pkgs/game-board-ui-client-ts/letters';
import {
  type Candidate,
  dropTile,
  moveDraftTile,
  pressCell,
  pressChangesCandidate,
  pressTile,
  swapRackTiles,
} from './word-tiles-candidate';
import {
  type BoardCursor,
  backspaceBoardKey,
  toggleBoardCursor,
  typeBoardKey,
} from './word-tiles-typing';

export type TypingController = {
  readonly cursor: () => BoardCursor | null;
  readonly setCursor: (next: BoardCursor | null) => void;
  readonly submit?: (() => boolean) | undefined;
};

function typingHandlers(
  candidate: () => Candidate,
  update: (change: (value: Candidate) => Candidate) => void,
  typing: TypingController
) {
  return {
    cursor: (id: string) => {
      const cell = parseCell(id);
      const pos = decodePosition(candidate().base);
      if (cell !== null && pos !== null)
        typing.setCursor(
          toggleBoardCursor(
            typing.cursor(),
            pos.board,
            candidate().placed,
            cell
          )
        );
    },
    typeLetter: (id: string, letter: string) => {
      const cell = parseCell(id);
      if (cell === null) return null;
      const before = candidate();
      const res = typeBoardKey({
        candidate: before,
        cursor: typing.cursor(),
        cell,
        key: letter,
      });
      typing.setCursor(res.cursor);
      if (res.candidate !== before) update(() => res.candidate);
      return res.focusCell === null ? null : cellName(res.focusCell);
    },
    backspace: () => {
      const before = candidate();
      const res = backspaceBoardKey(before, typing.cursor());
      typing.setCursor(res.cursor);
      if (res.candidate !== before) update(() => res.candidate);
      return res.focusCell === null ? null : cellName(res.focusCell);
    },
    submit: () => typing.submit?.() ?? false,
    clearCursor: () => typing.setCursor(null),
  };
}

export function letterRules(
  candidate: () => Candidate,
  editable: () => boolean,
  update: (change: (value: Candidate) => Candidate) => void,
  typing?: TypingController
): LetterRules {
  if (!editable()) return { mode: 'observe' };
  const select = (id: string) => update((c) => pressTile(c, Number(id)));
  if (candidate().exchange !== null) return { mode: 'exchange', select };
  return {
    mode: 'place',
    select,
    swap: (id, other) =>
      update((c) => swapRackTiles(c, Number(id), Number(other))),
    place: (id, square) => update((c) => dropTile(c, id, square)),
    move: (source, to) => update((c) => moveDraftTile(c, source, to)),
    eligible: (id) => {
      const cell = parseCell(id);
      return cell !== null && pressChangesCandidate(candidate(), cell);
    },
    choose: (id) => {
      const cell = parseCell(id);
      if (cell !== null) update((c) => pressCell(c, cell));
    },
    ...(typing ? typingHandlers(candidate, update, typing) : {}),
  };
}
