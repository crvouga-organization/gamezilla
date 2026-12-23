import { purposeOf } from '@product/chess-study-client/chess-move-words';
import {
  ChessGameReviewer,
  type ChessReviewMove,
  type ChessVerdict,
} from '@platform/chess-companion-shared/game-review';
import type {
  GameCompanion,
  GameReviewer,
  MoveVerdict,
  ReviewRequest,
} from '@platform/turn-game-shared/game-companion';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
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
import { ChessSecondLook } from './chess-second-look';
import { chessStanding } from './chess-standing';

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
  const words = new ChessReviewer(request.viewer);
  let ply = from;
  return {
    total: reviewer.total,
    think: () => reviewer.think(),
    next: (): MoveVerdict | null => {
      const verdict = reviewer.next();
      const move = moves[ply];
      if (verdict === null || move === undefined) return null;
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
        message: words.comment(verdict),
        mood: words.mood(verdict),
        remarks:
          verdict.side === request.viewer
            ? ownRemarks(verdict)
            : theirRemarks(verdict),
      };
    },
  };
}

export const chessCompanion: GameCompanion = {
  review: reviewChess,
  suggest: suggestChess,
  greet: greetChess,
  watch: watchChess,
  outlook: planChess,
  reading: readingChess,
  recap: recapChess,
};

export type ChessCompanion = typeof chessCompanion;
