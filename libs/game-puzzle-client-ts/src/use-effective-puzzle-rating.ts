import { useMyId } from '@libs/auth-client-ts/use-current-user';
import type { PuzzleFeedConfig } from '@libs/game-puzzle-shared-ts/feed-config';
import { resolveEffectivePuzzleRating } from '@libs/game-puzzle-shared-ts/feed-config';
import { resolveProfilePuzzleRating } from '@libs/game-puzzle-shared-ts/next-puzzle-selection';
import { puzzleOwnerKey } from '@libs/game-puzzle-shared-ts/puzzle-namespace';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';
import { usePuzzleFeedConfig } from './use-puzzle-feed-config';

type PuzzleRatingValueRow = { readonly value: number };

export type PuzzleRatingRead = {
  readonly rating: Accessor<number>;
  readonly isLoading: Accessor<boolean>;
};

export function usePuzzleProfileRating(): PuzzleRatingRead {
  const myId = useMyId();
  const { namespace } = usePuzzleGame();
  const query = createMemo(
    () => sql<PuzzleRatingValueRow>`
      SELECT rating AS value
      FROM chess_puzzle_profiles
      WHERE id = ${puzzleOwnerKey(namespace, myId())}
        AND deleted_at IS NULL
    `
  );
  const { rows, isLoading } = createQuery(query);
  const rating = createMemo(() => resolveProfilePuzzleRating(rows()[0]?.value));
  const loading = createMemo(() => myId().length > 0 && isLoading());
  return {
    rating,
    isLoading: loading,
  };
}

export function useEffectivePuzzleRatingFor(
  config: Accessor<PuzzleFeedConfig>
): PuzzleRatingRead {
  const profile = usePuzzleProfileRating();
  const rating = createMemo(() =>
    resolveEffectivePuzzleRating({
      config: config(),
      profileRating: profile.rating(),
    })
  );
  return {
    rating,
    isLoading: profile.isLoading,
  };
}

export function useEffectivePuzzleRating(): PuzzleRatingRead {
  const [config] = usePuzzleFeedConfig();
  return useEffectivePuzzleRatingFor(config);
}
