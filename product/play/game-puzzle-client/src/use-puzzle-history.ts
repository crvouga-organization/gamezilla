import { useMyId } from '@product/auth-client/use-current-user';
import type {
  PuzzleGameLogEntry,
  PuzzleStats,
} from '@product/game-puzzle-shared/stats';
import {
  derivePuzzleGameLog,
  derivePuzzleStats,
} from '@product/game-puzzle-shared/stats';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleAllInteractions } from './puzzle-feed-play-queries';
import { usePuzzleProfileRatings } from './use-puzzle-profile-ratings';
import { usePuzzleRatingEvents } from './use-puzzle-rating-events';

export function usePuzzleHistory(): {
  stats: Accessor<PuzzleStats>;
  gameLog: Accessor<readonly PuzzleGameLogEntry[]>;
  loading: Accessor<boolean>;
} {
  const myId = useMyId();
  const interactions = usePuzzleAllInteractions();
  const ratingEvents = usePuzzleRatingEvents();
  const profile = usePuzzleProfileRatings(myId);

  const stats = createMemo(() =>
    derivePuzzleStats({
      profileRating: profile.profileRating(),
      profileRatingDeviation: profile.profileRd(),
      ratingEvents: ratingEvents.events(),
      interactions: interactions.rows(),
    })
  );
  const gameLog = createMemo(() =>
    derivePuzzleGameLog(ratingEvents.events(), interactions.rows())
  );

  return {
    stats,
    gameLog,
    loading: createMemo(
      () =>
        myId().length === 0 ||
        profile.isLoading() ||
        ratingEvents.isLoading() ||
        interactions.isLoading()
    ),
  };
}
