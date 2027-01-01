import type {
  GameCompanion,
  GameReviewer,
  MoveVerdict,
  ReviewRequest,
} from '@platform/turn-game-shared/game-companion';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import {
  ChessGameReviewer,
  type ChessReviewMove,
  type ChessVerdict,
} from '@product/chess-companion-shared/game-review';
import { ChessSecondLook } from '@product/chess-match-shared/chess-second-look';
import { purposeOf } from '@product/chess-study-client/chess-move-words';
import { suggestChess } from './chess-hints';
import {
  greetChess,
  ownRemarks,
  planChess,
  theirRemarks,
  watchChess,
} from './chess-live-lines';
import { readingChess, recapChess } from './chess-recap';
import { ChessReviewer } from './chess-review-lines';
import { chessStanding } from './chess-standing';
import { chessTasks } from './chess-tasks';

function chessMoves(moves: readonly RecordedMove[]): ChessReviewMove[] {
  const known: ChessReviewMove[] = [];
  for (const move of moves) {
    if (move.action === undefined) break;
    known.push({
      uci: move.action,
      san: move.label,
      before: move.before,
      after: move.after,
    });
  }
  return known;
}

function betterThan(verdict: ChessVerdict): MoveVerdict['better'] {
  const { better } = verdict;
  return better === null
    ? null
    : {
        action: better.uci,
        label: better.san,
        reason: purposeOf(better.merits),
      };
}

function reviewChess(request: ReviewRequest): GameReviewer {
  const moves = chessMoves(request.moves);
  const from = request.from ?? 0;
  const reviewer =
    request.quick === true
      ? new ChessSecondLook(moves, from)
      : new ChessGameReviewer(moves, { from });
  const describe = describeReview(request, moves);
  return {
    total: reviewer.total,
    think: () => reviewer.think(),
    next: (): MoveVerdict | null => {
      const verdict = reviewer.next();
      return verdict && describe(verdict);
    },
  };
}

function describeReview(
  request: ReviewRequest,
  moves: readonly ChessReviewMove[]
) {
  const words = new ChessReviewer(request.viewer);
  let ply = request.from ?? 0;
  return (verdict: ChessVerdict): MoveVerdict => {
    const move = moves[ply];
    if (!move) throw new Error('Unexpected chess verdict');
    ply += 1;
    return {
      ply,
      side: verdict.side,
      label: move.san,
      grade: verdict.grade,
      firstSeatShare: verdict.whiteShare,
      score: chessStanding(verdict),
      accuracy: verdict.accuracy,
      phase: verdict.phase,
      centipawnLoss: verdict.centipawnLoss,
      better: betterThan(verdict),
      message: words.comment(verdict, request.quick !== true),
      mood: words.mood(verdict),
      remarks:
        verdict.side === request.viewer
          ? ownRemarks(verdict)
          : theirRemarks(verdict),
    };
  };
}

export const chessCompanion: GameCompanion = {
  tasks: chessTasks(chessMoves, describeReview),
  review: reviewChess,
  suggest: suggestChess,
  greet: greetChess,
  watch: watchChess,
  outlook: planChess,
  reading: readingChess,
  recap: recapChess,
};

export type ChessCompanion = typeof chessCompanion;
