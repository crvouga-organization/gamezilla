import type {
  GameCueTransition,
  TableCue,
} from '@pkgs/turn-game-shared-ts/game-cue';
import { boardTileCount, decodePosition } from './word-tiles-position';
import { puzzleProgress } from './word-tiles-puzzle';
import { relayPlays } from './word-tiles-relay';
import { RULESET } from './word-tiles-ruleset';

export function wordTilesCues(
  transition: GameCueTransition
): readonly TableCue[] {
  if (transition.before === null) return [];
  if (transition.action?.startsWith('swap:')) return ['card-deal'];
  const before = decodePosition(transition.before);
  const after = decodePosition(transition.after);
  if (before === null || after === null) return [];
  const added = boardTileCount(after.board) - boardTileCount(before.board);
  if (added <= 0) return [];
  return added === RULESET.rackSize
    ? ['place', 'word-accepted', 'shoot-the-moon']
    : ['place', 'word-accepted'];
}

function isSevenTilePlay(action: string | null | undefined): boolean {
  return (action?.match(/=/g) ?? []).length === RULESET.rackSize;
}

export function wordTilesPuzzleCues(
  transition: GameCueTransition
): readonly TableCue[] {
  if (transition.before === null) return [];
  const plays = relayPlays(transition.after);
  if (plays) {
    const beforeCount = relayPlays(transition.before)?.length ?? 0;
    if (plays.length <= beforeCount) return [];
    return isSevenTilePlay(plays.at(-1))
      ? ['word-accepted', 'shoot-the-moon']
      : ['word-accepted'];
  }
  const before = puzzleProgress(transition.before);
  const after = puzzleProgress(transition.after);
  if (after.played === null || after.played === before.played) return [];
  return isSevenTilePlay(after.played)
    ? ['word-accepted', 'shoot-the-moon']
    : ['word-accepted'];
}
