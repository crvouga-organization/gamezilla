import type {
  GameCueTransition,
  TableCue,
} from '@pkgs/turn-game-shared-ts/game-cue';
import { parseNumberlinkAction } from './numberlink-action';
import { decodeNumberlinkDefinition } from './numberlink-definition';
import {
  connectedPairs,
  decodeNumberlinkState,
  numberlinkComplete,
} from './numberlink-state';
import type {
  NumberlinkAction,
  NumberlinkDefinition,
  NumberlinkState,
} from './numberlink-types';

type Played = {
  readonly board: NumberlinkDefinition;
  readonly from: NumberlinkState;
  readonly to: NumberlinkState;
  readonly action: NumberlinkAction;
};

function readPlayed(transition: GameCueTransition): Played | null {
  const { before, after, action, definition } = transition;
  if (before === null || action === null || definition === undefined)
    return null;
  const board = decodeNumberlinkDefinition(definition);
  const played = parseNumberlinkAction(action);
  if (!board.valid || played === null) return null;
  const from = decodeNumberlinkState(board.value, before);
  const to = decodeNumberlinkState(board.value, after);
  if (!from.valid || !to.valid) return null;
  return { board: board.value, from: from.value, to: to.value, action: played };
}

export function numberlinkCues(
  transition: GameCueTransition
): readonly TableCue[] {
  if (transition.before === transition.after) return [];
  const played = readPlayed(transition);
  if (played === null || played.action.cells.length === 0) return [];
  const { board, from, to, action } = played;
  // The puzzle player already announces a solve or pack completion.
  if (numberlinkComplete(board, to)) return [];
  if (
    connectedPairs(board, to).includes(action.pairId) &&
    !connectedPairs(board, from).includes(action.pairId)
  )
    return ['pair-connected'];
  const cut = from.paths.some(
    (path) =>
      path.pairId !== action.pairId &&
      to.paths.find((after) => after.pairId === path.pairId)?.cells.length !==
        path.cells.length
  );
  return cut ? ['path-cut'] : [];
}
