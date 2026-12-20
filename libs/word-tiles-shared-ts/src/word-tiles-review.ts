import type { RecordedMove } from '@pkgs/turn-game-shared-ts/game-rules';
import { actionLayout } from './word-tiles-action';
import type { PlacementScore } from './word-tiles-placement';
import { playEncoded } from './word-tiles-play';
import {
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from './word-tiles-position';
import type { WordTilesSeatCount } from './word-tiles-ruleset';
import { dictionaryKey } from './word-tiles-settings';

export type ScoringPlay = {
  readonly ply: number;
  readonly action: string;
  readonly before: WordTilesPosition;
  readonly after: WordTilesPosition;
  readonly score: PlacementScore;
};

export function replayWordTiles(
  seats: WordTilesSeatCount,
  actions: readonly string[],
  ply: number,
  scores?: ScoringPlay[]
) {
  const first = actions[0];
  const layout = actionLayout(typeof first === 'string' ? first : '');
  let before = newPosition(seats, dictionaryKey(layout), layout);
  let position = encodePosition(before);
  const moves: RecordedMove[] = [];
  let offered: WordTilesPosition | undefined;
  for (const action of actions.slice(0, ply)) {
    const step = playEncoded(position, action);
    if (!step) return null;
    const { position: after, label, score } = step.played;
    moves.push({ action, label, before: position, after: step.position });
    if (score && scores)
      scores.push({
        ply: moves.length - (offered ? 1 : 0),
        action: before.pending ?? action,
        before: offered ?? before,
        after,
        score,
      });
    offered = after.pending ? before : undefined;
    position = step.position;
    before = after;
  }
  return { position, moves };
}

export function scoringPlays(
  final: WordTilesPosition,
  actions: readonly string[],
  completedReplay = false
): readonly ScoringPlay[] {
  if (!final.ended && !completedReplay) return [];
  const plays: ScoringPlay[] = [];
  const replay = replayWordTiles(final.seats, actions, actions.length, plays);
  if (replay?.position !== encodePosition(final)) return [];
  return plays.sort((a, b) => b.score.total - a.score.total || a.ply - b.ply);
}
