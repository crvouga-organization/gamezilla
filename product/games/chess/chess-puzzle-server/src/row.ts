import { CHESS_TURN_GAMES } from '@product/chess-game-shared/chess-game';
import type { Puzzle } from '@product/chess-puzzle-shared/puzzle-validation';
import type { CatalogueRow } from '@product/game-puzzle-shared/puzzle-catalogue';
import { admitCataloguePuzzle } from '@product/game-puzzle-shared/puzzle-catalogue';

export type PuzzleBatchEntry = {
  puzzleId: string;
  row: CatalogueRow;
};

export function puzzleTableRowOf(puzzle: Puzzle): CatalogueRow {
  const admission = admitCataloguePuzzle(CHESS_TURN_GAMES, {
    record: {
      id: puzzle.id,
      position: puzzle.fen,
      line: puzzle.moves,
      rating: puzzle.rating,
      ratingDeviation: puzzle.ratingDeviation,
      popularity: puzzle.popularity,
      plays: puzzle.plays,
      themes: puzzle.themes,
    },
    source: { url: puzzle.sourceGameUrl, tags: puzzle.openingTags },
  });
  if (!admission.ok)
    throw new Error(
      `the catalogue refused a puzzle chess validated (${admission.reason}): ${admission.detail}`
    );
  return admission.row;
}
