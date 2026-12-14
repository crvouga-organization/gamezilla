import { parseCell } from '@libs/word-tiles-shared-ts/word-tiles-board';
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

export function letterRules(
  candidate: () => Candidate,
  editable: () => boolean,
  update: (change: (value: Candidate) => Candidate) => void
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
  };
}
