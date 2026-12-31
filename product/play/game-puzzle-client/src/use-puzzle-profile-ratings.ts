import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { puzzleOwnerKey } from '@product/game-puzzle-shared/puzzle-namespace';
import {
  DEFAULT_PUZZLE_RATING_STATE,
  isProvisionalPuzzleRating,
} from '@product/game-puzzle-shared/rating';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';

type PuzzleProfileRatingsRow = {
  readonly rating: number | null;
  readonly rating_deviation: number | null;
};

export function usePuzzleProfileRatings(myId: Accessor<string>): {
  readonly profileRating: Accessor<number>;
  readonly profileRd: Accessor<number>;
  readonly provisional: Accessor<boolean>;
  readonly isLoading: Accessor<boolean>;
} {
  const { paintReady } = useSyncEngine();
  const { namespace } = usePuzzleGame();
  const { rows, isLoading } = createQuery(() =>
    paintReady() && myId().length > 0
      ? sql<PuzzleProfileRatingsRow>`
          SELECT rating, rating_deviation
          FROM chess_puzzle_profiles
          WHERE id = ${puzzleOwnerKey(namespace, myId())}
            AND deleted_at IS NULL
        `
      : sql<PuzzleProfileRatingsRow>`
          SELECT
            CAST(NULL AS REAL) AS rating,
            CAST(NULL AS REAL) AS rating_deviation
          WHERE false
        `
  );
  const profileRating = createMemo(() =>
    paintReady() ? (rows()[0]?.rating ?? 0) : 0
  );
  const profileRd = createMemo(() => {
    const rd = paintReady() ? (rows()[0]?.rating_deviation ?? 0) : 0;
    return rd > 0 ? rd : DEFAULT_PUZZLE_RATING_STATE.ratingDeviation;
  });
  return {
    profileRating,
    profileRd,
    provisional: createMemo(() => isProvisionalPuzzleRating(profileRd())),
    isLoading: createMemo(
      () => !paintReady() || (myId().length > 0 && isLoading())
    ),
  };
}
