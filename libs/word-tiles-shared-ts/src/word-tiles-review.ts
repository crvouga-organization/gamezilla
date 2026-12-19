import { parseAction } from './word-tiles-action';
import type { PlacementScore } from './word-tiles-placement';
import { playAction } from './word-tiles-play';
import {
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from './word-tiles-position';

export type ScoringPlay = {
  readonly ply: number;
  readonly action: string;
  readonly before: WordTilesPosition;
  readonly after: WordTilesPosition;
  readonly score: PlacementScore;
};

export function scoringPlays(
  final: WordTilesPosition,
  actions: readonly string[],
  completedReplay = false
): readonly ScoringPlay[] {
  if (!final.ended && !completedReplay) return [];
  let before = newPosition(final.seats, final.lexicon);
  const plays: ScoringPlay[] = [];
  for (const [index, text] of actions.entries()) {
    const action = parseAction(text);
    if (!action) return [];
    const played = playAction(before, action);
    if (!played) return [];
    if (played.score)
      plays.push({
        ply: index + 1,
        action: text,
        before,
        after: played.position,
        score: played.score,
      });
    before = played.position;
  }
  if (encodePosition(before) !== encodePosition(final)) return [];
  return plays.sort((a, b) => b.score.total - a.score.total || a.ply - b.ply);
}
