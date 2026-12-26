import { useMyId } from '@product/auth-client/use-current-user';
import type { PuzzleCompletion } from '@product/game-puzzle-shared/completion';
import { derivePuzzleCompletion } from '@product/game-puzzle-shared/completion';
import type { PuzzleInteractionRow } from '@product/game-puzzle-shared/interaction-entities';
import type { PuzzlePlayStatus } from '@product/game-puzzle-shared/play-attr';
import { PUZZLE_PLAY_STATUS } from '@product/game-puzzle-shared/play-attr';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleOutcomes } from './puzzle-feed-play-queries';
import { usePuzzleProfileRatings } from './use-puzzle-profile-ratings';
import { usePuzzleRatingEvents } from './use-puzzle-rating-events';

export function usePuzzleCompletion(args: {
  puzzleId: Accessor<string>;
  interactions: Accessor<readonly PuzzleInteractionRow[]>;
  status: Accessor<PuzzlePlayStatus | 'loading'>;
}): Accessor<PuzzleCompletion | null> {
  const myId = useMyId();
  const isOver = createMemo(() => {
    const status = args.status();
    return (
      status === PUZZLE_PLAY_STATUS.solved ||
      status === PUZZLE_PLAY_STATUS.revealed
    );
  });
  const outcomes = usePuzzleOutcomes(isOver);
  const ratingEvents = usePuzzleRatingEvents();
  const { profileRating, isLoading } = usePuzzleProfileRatings(myId);
  return createMemo(() => {
    if (!isOver()) return null;
    if (outcomes.isLoading() || ratingEvents.isLoading() || isLoading())
      return null;
    return derivePuzzleCompletion({
      interactions: args.interactions(),
      puzzleId: args.puzzleId(),
      allInteractions: outcomes.rows(),
      ratingEvents: ratingEvents.events(),
      profileRating: profileRating(),
    });
  });
}
