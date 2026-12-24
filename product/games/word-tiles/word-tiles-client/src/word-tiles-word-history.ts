import { parseAction } from '@product/word-tiles-shared/word-tiles-action';
import { cellName } from '@product/word-tiles-shared/word-tiles-board';
import { evaluatePlacement } from '@product/word-tiles-shared/word-tiles-placement';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';

export function playedWords(moves: readonly RecordedMove[]) {
  return moves.flatMap((move, index) => {
    const action = parseAction(move.action ?? '');
    if (action?.kind !== 'place' || removed(moves[index + 1])) return [];
    const before = decodePosition(move.before);
    if (!before) return [];
    const result = evaluatePlacement(
      before.board,
      action.placed,
      before.ruleset
    );
    if (!result.ok) return [];
    return result.score.words.map(({ word, cells, direction, points }) => ({
      word,
      direction,
      points,
      turn: index + 1,
      start: cellName(cells[0] ?? 0, Math.sqrt(before.board.length)),
    }));
  });
}

function removed(move: RecordedMove | undefined) {
  const decision = parseAction(move?.action ?? '');
  return decision?.kind === 'decision' && decision.decision === 'upheld';
}
