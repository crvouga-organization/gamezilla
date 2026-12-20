import { PUZZLE_CANDIDATE_LIMIT } from '@libs/game-puzzle-shared-ts/next-puzzle-selection';
import { puzzleNamespaceCondition } from '@libs/game-puzzle-shared-ts/puzzle-namespace';
import {
  type PuzzleGame,
  setupPuzzle,
} from '@libs/game-puzzle-shared-ts/puzzle-setup';
import { lineActions } from '@libs/game-puzzle-shared-ts/step';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';
import { readStringArray } from './puzzle-play-queries';
import type { SprintPuzzle } from './puzzle-sprint';

type SprintRow = {
  id: string;
  fen: string;
  moves: string;
  rating: number;
  rating_deviation: number;
  popularity: number;
  nb_plays: number;
  themes: unknown;
};

function prepare(game: PuzzleGame, row: SprintRow): SprintPuzzle | null {
  if (
    typeof row.moves !== 'string' ||
    typeof row.fen !== 'string' ||
    !row.moves ||
    !row.fen
  )
    return null;
  const line = lineActions(row.moves);
  const themes = readStringArray(row.themes);
  const verdict = game.puzzles.content.validate({
    id: row.id,
    position: row.fen,
    line,
    rating: row.rating,
    ratingDeviation: row.rating_deviation,
    popularity: row.popularity,
    plays: row.nb_plays,
    themes,
  });
  if (!verdict.ok) return null;
  const setup = setupPuzzle(game, row.fen, line);
  if (setup.kind !== 'ready' || setup.status !== 'solving') return null;
  return {
    id: row.id,
    start: row.fen,
    position: setup.displayPosition,
    line,
    idx: setup.solveIdx,
    solverSide: setup.solverSide,
    themes,
  };
}

export function useSprintBank(owner: string) {
  const { game, namespace } = usePuzzleGame();
  const { rows, isLoading } = createQuery(
    () => sql<SprintRow>`
    SELECT p.id, p.fen, p.moves, p.rating, p.rating_deviation,
           p.popularity, p.nb_plays, p.themes
    FROM chess_puzzle_rating_events AS r
    JOIN chess_puzzles AS p ON p.id = r.puzzle_id
    WHERE r.owner_id = ${owner}
      AND r.deleted_at IS NULL AND p.deleted_at IS NULL
      AND ${puzzleNamespaceCondition(namespace, 'puzzle_id')}
    ORDER BY r."at" DESC, r.id
    LIMIT ${PUZZLE_CANDIDATE_LIMIT}
  `
  );
  const puzzles = createMemo(() => {
    const bank: SprintPuzzle[] = [];
    if (isLoading() || !owner || !game.puzzles.source) return bank;
    const same =
      game.puzzles.judge?.samePosition ?? ((a: string, b: string) => a === b);
    for (const row of rows()) {
      try {
        const puzzle = prepare(game, row);
        if (
          puzzle &&
          !bank.some((item) => same(item.position, puzzle.position))
        )
          bank.push(puzzle);
      } catch {
        continue;
      }
    }
    return bank;
  });
  return { puzzles, isLoading };
}
