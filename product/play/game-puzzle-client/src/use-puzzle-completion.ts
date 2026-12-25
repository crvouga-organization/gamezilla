import { useMyId } from '@libs/auth-client-ts/use-current-user';
import type { PuzzleCompletion } from '@libs/game-puzzle-shared-ts/completion';
import { derivePuzzleCompletion } from '@libs/game-puzzle-shared-ts/completion';
import type { PuzzleInteractionRow } from '@libs/game-puzzle-shared-ts/interaction-entities';
import type { PuzzlePlayStatus } from '@libs/game-puzzle-shared-ts/play-attr';
import { PUZZLE_PLAY_STATUS } from '@libs/game-puzzle-shared-ts/play-attr';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleOutcomes } from './puzzle-play-queries';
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
