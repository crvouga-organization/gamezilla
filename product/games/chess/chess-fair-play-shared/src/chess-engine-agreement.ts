import {
  ChessReader,
  type Reading,
  shareOf,
} from '@product/chess-companion-shared/chess-reader';
import type { ChessReviewMove } from '@product/chess-companion-shared/game-review';
import { inBook } from '@product/chess-companion-shared/openings';
import type { Slices } from '@product/chess-companion-shared/slices';
import type {
  AgreementModel,
  MoveEvaluation,
} from '@product/game-analysis-shared/engine-agreement';
import { Chess } from 'chess.js';

const AGREEMENT_NODES = 3_000;

export const CHESS_AGREEMENT_MODEL: AgreementModel = {
  match: {
    base: -0.0414,
    gap: 0.9383,
    gapSquared: 0.1185,
    rating: 0.3059,
    gapByRating: 0.2015,
  },
  loss: {
    base: -3.3778,
    gap: 0.2263,
    gapSquared: -0.1399,
    rating: -0.427,
    gapByRating: -0.0988,
  },
  lossVariance: 0.0897,
  agreementSpread: 1.0971,
  accuracySpread: 1.2148,
  correlation: 0.571,
  ratings: { lowest: 1_000, highest: 2_800 },
};

const OPENING_PLIES = 10;

type Known = { readonly best: Reading; readonly second: Reading };

function* playedShare(
  reader: ChessReader,
  move: ChessReviewMove,
  { best, second }: Known
): Slices<number> {
  if (move.uci === best.best) return shareOf(best);
  if (move.uci === second.best) return shareOf(second);
  const after = yield* reader.reading(move.after);
  return after === null ? shareOf(best) : 1 - shareOf(after);
}

function* evaluation(
  reader: ChessReader,
  move: ChessReviewMove
): Slices<Omit<MoveEvaluation, 'book'> | null> {
  const board = new Chess(move.before);
  const best = yield* reader.reading(move.before);
  if (best === null || best.best === '') return null;
  const judged = {
    side: board.turn() === 'w' ? 'white' : 'black',
    matched: move.uci === best.best,
    best: shareOf(best),
  };
  const second =
    board.moves().length === 1
      ? null
      : yield* reader.reading(move.before, best.raw);
  if (second === null) return { ...judged, second: null, played: judged.best };
  return {
    ...judged,
    second: shareOf(second),
    played: yield* playedShare(reader, move, { best, second }),
  };
}

export function* evaluateChessMoves(
  moves: readonly ChessReviewMove[]
): Slices<readonly MoveEvaluation[]> {
  const reader = new ChessReader(AGREEMENT_NODES);
  const evaluated: MoveEvaluation[] = [];
  const labels: string[] = [];
  let onBook = true;
  for (const [index, move] of moves.entries()) {
    labels.push(move.san);
    onBook &&= inBook(labels);
    if (index < OPENING_PLIES) continue;
    const judged = yield* evaluation(reader, move);
    if (judged !== null) evaluated.push({ ...judged, book: onBook });
  }
  return evaluated;
}
