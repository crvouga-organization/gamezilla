import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyId } from '@product/auth-client/use-current-user';
import type { PuzzleFeedConfig } from '@product/game-puzzle-shared/puzzle-feed-config';
import { resolveEffectivePuzzleRating } from '@product/game-puzzle-shared/puzzle-feed-config';
import { resolveProfilePuzzleRating } from '@product/game-puzzle-shared/puzzle-feed-selection';
import { puzzleOwnerKey } from '@product/game-puzzle-shared/puzzle-namespace';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { usePuzzleFeedConfig } from './use-puzzle-feed-config';

type PuzzleRatingValueRow = { readonly value: number };

export type PuzzleRatingRead = {
  readonly rating: Accessor<number>;
  readonly isLoading: Accessor<boolean>;
};

function usePuzzleProfileRating(): PuzzleRatingRead {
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
  return {
    rating: createMemo(() => resolveProfilePuzzleRating(rows()[0]?.value)),
    isLoading: createMemo(() => myId().length > 0 && isLoading()),
  };
}

export function useEffectivePuzzleRatingFor(
  config: Accessor<PuzzleFeedConfig>
): PuzzleRatingRead {
  const profile = usePuzzleProfileRating();
  return {
    rating: createMemo(() =>
      resolveEffectivePuzzleRating({
        config: config(),
        profileRating: profile.rating(),
      })
    ),
    isLoading: profile.isLoading,
  };
}

export function useEffectivePuzzleRating(): PuzzleRatingRead {
  const [config] = usePuzzleFeedConfig();
  return useEffectivePuzzleRatingFor(config);
}
