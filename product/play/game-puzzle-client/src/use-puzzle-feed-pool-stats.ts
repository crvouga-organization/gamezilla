import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMyId } from '@product/auth-client/use-current-user';
import { PUZZLE_RATING_BAND_SIZE } from '@product/game-puzzle-shared/pool-ratings';
import {
  type PuzzleFeedConfig,
  resolveEffectivePuzzleRating,
} from '@product/game-puzzle-shared/puzzle-feed-config';
import {
  buildPuzzleMatchedCountSql,
  buildPuzzleTotalCountSql,
} from '@product/game-puzzle-shared/puzzle-feed-sql';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { usePuzzleProfileRatings } from './use-puzzle-profile-ratings';

export type PuzzleFeedPoolStats = {
  readonly matched: Accessor<number>;
  readonly total: Accessor<number>;
  readonly isLoading: Accessor<boolean>;
};

export function usePuzzleFeedPoolStats(
  config: Accessor<PuzzleFeedConfig>
): PuzzleFeedPoolStats {
  const myId = useMyId();
  const profile = usePuzzleProfileRatings(myId);
  const { namespace } = usePuzzleGame();
  const matched = createQuery(() =>
    buildPuzzleMatchedCountSql({
      namespace,
      rating: resolveEffectivePuzzleRating({
        config: config(),
        profileRating: profile.profileRating(),
      }),
      halfWindow: PUZZLE_RATING_BAND_SIZE,
      ownerId: myId(),
      historyFilter: config().historyFilter,
      themes: config().themes,
      currentPuzzleId: null,
    })
  );
  const total = createQuery(() => buildPuzzleTotalCountSql(namespace));
  return {
    matched: createMemo(() => matched.rows()[0]?.value ?? 0),
    total: createMemo(() => total.rows()[0]?.value ?? 0),
    isLoading: createMemo(
      () => profile.isLoading() || matched.isLoading() || total.isLoading()
    ),
  };
}
