import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { PUZZLE_CANDIDATE_LIMIT } from '@product/game-puzzle-shared/puzzle-feed-selection';
import { puzzleNamespaceCondition } from '@product/game-puzzle-shared/puzzle-namespace';
import {
  type PuzzleGame,
  setupPuzzle,
} from '@product/game-puzzle-shared/puzzle-setup';
import { lineActions } from '@product/game-puzzle-shared/step';
import { createMemo } from 'solid-js';
import type { PuzzleChallengeEntry } from './puzzle-challenge';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { readStringArray } from './puzzle-feed-play-queries';

type PuzzleChallengeRow = {
  id: string;
  position: string;
  moves: string;
  rating: number;
  rating_deviation: number;
  popularity: number;
  nb_plays: number;
  themes: unknown;
};

function prepare(
  game: PuzzleGame,
  row: PuzzleChallengeRow
): PuzzleChallengeEntry | null {
  if (
    typeof row.moves !== 'string' ||
    typeof row.position !== 'string' ||
    !row.moves ||
    !row.position
  )
    return null;
  const line = lineActions(row.moves);
  const themes = readStringArray(row.themes);
  const verdict = game.puzzles.content.validate({
    id: row.id,
    position: row.position,
    line,
    rating: row.rating,
    ratingDeviation: row.rating_deviation,
    popularity: row.popularity,
    plays: row.nb_plays,
    themes,
  });
  if (!verdict.ok) return null;
  const setup = setupPuzzle(game, row.position, line);
  if (setup.kind !== 'ready' || setup.status !== 'solving') return null;
  return {
    id: row.id,
    start: row.position,
    position: setup.displayPosition,
    line,
    idx: setup.solveIdx,
    solverSide: setup.solverSide,
    themes,
  };
}

function puzzleChallengeQuery(owner: string, namespace: string) {
  return sql<PuzzleChallengeRow>`
    SELECT p.id, p.fen AS position, p.moves, p.rating, p.rating_deviation,
           p.popularity, p.nb_plays, p.themes
    FROM chess_puzzle_rating_events AS r
    JOIN chess_puzzles AS p ON p.id = r.puzzle_id
    WHERE r.owner_id = ${owner}
      AND r.deleted_at IS NULL AND p.deleted_at IS NULL
      AND ${puzzleNamespaceCondition(namespace, 'puzzle_id')}
    ORDER BY r."at" DESC, r.id
    LIMIT ${PUZZLE_CANDIDATE_LIMIT}
  `;
}

export function usePuzzleChallengeBank(owner: string) {
  const { game, namespace } = usePuzzleGame();
  const { rows, isLoading } = createQuery(() =>
    puzzleChallengeQuery(owner, namespace)
  );
  const puzzles = createMemo(() => {
    const bank: PuzzleChallengeEntry[] = [];
    if (isLoading() || !owner) return bank;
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
