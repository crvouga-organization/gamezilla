import { useMyId } from '@product/auth-client/use-current-user';
import { puzzleNamespaceCondition } from '@product/game-puzzle-shared/puzzle-namespace';
import type {
  PuzzleRatingEvent,
  PuzzleRatingEventSqlRow,
} from '@product/game-puzzle-shared/rating-event';
import { ratingEventFromSql } from '@product/game-puzzle-shared/rating-event';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';

const RATING_EVENT_LIMIT = 5000;

export type PuzzleRatingEventsRead = {
  readonly events: Accessor<readonly PuzzleRatingEvent[]>;
  readonly isLoading: Accessor<boolean>;
};

export function usePuzzleRatingEvents(): PuzzleRatingEventsRead {
  const myId = useMyId();
  const { namespace } = usePuzzleGame();
  const { rows, isLoading } = createQuery(
    () => sql<PuzzleRatingEventSqlRow>`
      SELECT
        puzzle_id,
        puzzle_rating,
        outcome,
        score_permille,
        rating_before,
        rating_after,
        rating_deviation_before,
        rating_deviation_after,
        "at"
      FROM chess_puzzle_rating_events
      WHERE owner_id = ${myId()}
        AND deleted_at IS NULL
        AND ${puzzleNamespaceCondition(namespace, 'puzzle_id')}
      ORDER BY "at" ASC, id
      LIMIT ${RATING_EVENT_LIMIT}
    `
  );
  return {
    events: createMemo(() => rows().map(ratingEventFromSql)),
    isLoading: createMemo(() => myId().length > 0 && isLoading()),
  };
}

export function useIsPuzzleAlreadyRated(puzzleId: Accessor<string>): {
  readonly rated: Accessor<boolean>;
  readonly isLoading: Accessor<boolean>;
} {
  const { events, isLoading } = usePuzzleRatingEvents();
  return {
    rated: createMemo(() =>
      events().some((event) => event.puzzleId === puzzleId())
    ),
    isLoading,
  };
}
