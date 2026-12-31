import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import { newQuoridor, playQuoridor } from './quoridor';
import type { Quoridor } from './quoridor-geometry';
import { missedTactic, type QuoridorTactic } from './quoridor-tactics';
import { type WallChange, wallChange } from './quoridor-wall-review';

function same<T>(a: readonly T[], b: readonly T[]) {
  return a.length === b.length && a.every((value, i) => b[i] === value);
}

type Review = {
  readonly tactics: readonly QuoridorTactic[];
  readonly changes: readonly WallChange[];
};

const EMPTY: Review = { tactics: [], changes: [] };

export function collectReview(
  final: Quoridor,
  playedMoves: readonly Pick<RecordedMove, 'action'>[] | undefined,
  { completedReplay }: { completedReplay?: boolean | undefined } = {}
): Review {
  if (
    !(completedReplay ?? final.winner !== null) ||
    playedMoves?.length !== final.actions.length
  )
    return EMPTY;
  const tactics: QuoridorTactic[] = [];
  const changes: WallChange[] = [];
  let before = newQuoridor(final.mode, {
    size: final.size,
    walls: final.startingWalls,
  });
  for (const [index, action] of final.actions.entries()) {
    if (playedMoves[index]?.action !== action) return EMPTY;
    const after = playQuoridor(before, action);
    if (!after) return EMPTY;
    const tactic = missedTactic(before, action, after);
    if (tactic) tactics.push(tactic);
    const change = wallChange(before, action, after);
    if (change) changes.push(change);
    before = after;
  }
  return samePosition(before, final) ? { tactics, changes } : EMPTY;
}

function samePosition(before: Quoridor, final: Quoridor) {
  return (
    before.winner === final.winner &&
    before.turn === final.turn &&
    same(before.pawns, final.pawns) &&
    same(before.walls, final.walls) &&
    same(before.remaining, final.remaining)
  );
}
