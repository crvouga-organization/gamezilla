import type {
  CompanionTasks,
  MoveVerdict,
  ReviewRequest,
} from '@platform/turn-game-shared/game-companion';
import type {
  ChessReviewMove,
  ChessVerdict,
} from '@product/chess-companion-shared/game-review';
import {
  chessReply,
  prepareChessTask,
  runChessTask as run,
} from '@product/chess-match-shared/chess-reply';
import { describeChessHint } from './chess-hints';

export function chessTasks(
  convert: (moves: ReviewRequest['moves']) => ChessReviewMove[],
  describe: (
    request: ReviewRequest,
    moves: readonly ChessReviewMove[]
  ) => (verdict: ChessVerdict) => MoveVerdict
): CompanionTasks {
  return {
    prepare: prepareChessTask,
    review(request, emit, done) {
      const moves = convert(request.moves);
      const from = request.from ?? 0;
      const format = describe(request, moves);
      let count = 0;
      return run(
        { kind: 'review', moves, from, quick: request.quick === true },
        (result) =>
          done(
            result?.kind === 'review' &&
              result.count === count &&
              count + from === request.moves.length
          ),
        (verdict) => {
          count++;
          emit(format(verdict));
        }
      );
    },
    suggest(position, done) {
      return run({ kind: 'hint', position }, (result) =>
        done(
          result?.kind === 'hint'
            ? describeChessHint(position, result.suggestion)
            : null
        )
      );
    },
    reply: chessReply,
  };
}
