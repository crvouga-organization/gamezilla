import { createQuery } from '@platform/sync-engine-client/create-query';
import type { PuzzleFeedHistoryFilter } from '@product/game-puzzle-shared/puzzle-feed-config';
import type {
  PuzzleCandidateRow,
  PuzzleExhaustedCandidateRow,
} from '@product/game-puzzle-shared/puzzle-feed-selection';
import {
  buildExhaustedPuzzleCandidatesSql,
  buildPuzzleCandidatesSql,
} from '@product/game-puzzle-shared/puzzle-feed-selection';
import type { Accessor } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';

export type PuzzleCandidatesQueryArgs = {
  readonly rating: Accessor<number>;
  readonly ownerId: Accessor<string>;
  readonly currentPuzzleId: Accessor<string | null>;
  readonly historyFilter: Accessor<PuzzleFeedHistoryFilter>;
  readonly themes: Accessor<readonly string[]>;
  readonly halfWindow: Accessor<number | null>;
  readonly pickOffset?: Accessor<number>;
};

export function usePuzzleCandidatesQuery(args: PuzzleCandidatesQueryArgs): {
  readonly rows: Accessor<readonly PuzzleCandidateRow[]>;
  readonly isLoading: Accessor<boolean>;
} {
  const { namespace } = usePuzzleGame();
  const query = createQuery(() =>
    buildPuzzleCandidatesSql({
      namespace,
      rating: args.rating(),
      halfWindow: args.halfWindow(),
      ownerId: args.ownerId(),
      historyFilter: args.historyFilter(),
      themes: args.themes(),
      currentPuzzleId: args.currentPuzzleId(),
      pickOffset: args.pickOffset?.() ?? 0,
    })
  );
  return {
    rows: query.rows,
    isLoading: query.isLoading,
  };
}

export function useExhaustedPuzzleCandidatesQuery(args: {
  readonly ownerId: Accessor<string>;
  readonly themes: Accessor<readonly string[]>;
  readonly currentPuzzleId: Accessor<string | null>;
  readonly enabled: Accessor<boolean>;
}): {
  readonly rows: Accessor<readonly PuzzleExhaustedCandidateRow[]>;
  readonly isLoading: Accessor<boolean>;
} {
  const { namespace } = usePuzzleGame();
  const query = createQuery(() =>
    buildExhaustedPuzzleCandidatesSql({
      namespace,
      ownerId: args.enabled() ? args.ownerId() : '',
      themes: args.themes(),
      currentPuzzleId: args.currentPuzzleId(),
    })
  );
  return {
    rows: () => (args.enabled() ? query.rows() : []),
    isLoading: query.isLoading,
  };
}
