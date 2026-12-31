import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import { PUZZLE_RATING_BAND_SIZE } from '@product/game-puzzle-shared/pool-ratings';
import type { PuzzleFeedHistoryFilter } from '@product/game-puzzle-shared/puzzle-feed-config';
import {
  computeNextPuzzleLoading,
  type PuzzlePickSource,
  pickNextPuzzle,
  puzzleSelectionHalfWindow,
  resolvePuzzlePickOffset,
} from '@product/game-puzzle-shared/puzzle-feed-selection';
import {
  buildPuzzleBandCountSql,
  buildPuzzleMatchedCountSql,
  buildPuzzlePoolArrivalReadSql,
} from '@product/game-puzzle-shared/puzzle-feed-sql';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { useEffectivePuzzleRating } from './use-effective-puzzle-rating';
import {
  useExhaustedPuzzleCandidatesQuery,
  usePuzzleCandidatesQuery,
} from './use-puzzle-candidates-query';
import { usePuzzleFeedConfig } from './use-puzzle-feed-config';
import { usePuzzleProfileRatings } from './use-puzzle-profile-ratings';

function usePuzzleCandidateQueries(args: {
  rating: Accessor<number>;
  myId: Accessor<string>;
  currentPuzzleId: Accessor<string | null>;
  pickOffset: Accessor<number>;
  historyFilter: Accessor<PuzzleFeedHistoryFilter>;
  themes: Accessor<readonly string[]>;
  halfWindow: Accessor<number>;
}) {
  const banded = usePuzzleCandidatesQuery({
    rating: args.rating,
    ownerId: args.myId,
    currentPuzzleId: args.currentPuzzleId,
    historyFilter: args.historyFilter,
    themes: args.themes,
    halfWindow: args.halfWindow,
    pickOffset: args.pickOffset,
  });
  const fallback = usePuzzleCandidatesQuery({
    rating: args.rating,
    ownerId: args.myId,
    currentPuzzleId: args.currentPuzzleId,
    historyFilter: args.historyFilter,
    themes: args.themes,
    halfWindow: () => null,
    pickOffset: args.pickOffset,
  });
  const exhausted = useExhaustedPuzzleCandidatesQuery({
    ownerId: args.myId,
    themes: args.themes,
    currentPuzzleId: args.currentPuzzleId,
    enabled: () =>
      args.historyFilter() === 'neverSeen' && args.themes().length === 0,
  });
  return { banded, fallback, exhausted };
}

function useLocalPuzzleTotal(rating: Accessor<number>): {
  readonly total: Accessor<number>;
  readonly isLoading: Accessor<boolean>;
} {
  const { namespace } = usePuzzleGame();
  const { rows, isLoading } = createQuery(() =>
    buildPuzzleBandCountSql({
      namespace,
      rating: rating(),
      halfWindow: PUZZLE_RATING_BAND_SIZE,
    })
  );
  return {
    total: createMemo(() => Number(rows()[0]?.value ?? 0)),
    isLoading,
  };
}

function useReadingSincePoolArrived(
  poolReady: Accessor<boolean>
): Accessor<boolean> {
  const { namespace } = usePuzzleGame();
  const { isLoading } = createQuery(() =>
    buildPuzzlePoolArrivalReadSql({ namespace, poolArrived: poolReady() })
  );
  return isLoading;
}

type FeedFilter = {
  readonly myId: Accessor<string>;
  readonly historyFilter: Accessor<PuzzleFeedHistoryFilter>;
  readonly themes: Accessor<readonly string[]>;
  readonly halfWindow: Accessor<number>;
};

function useMatchedPuzzleCount(
  args: FeedFilter & { readonly rating: Accessor<number> }
): {
  readonly count: Accessor<number>;
  readonly isLoading: Accessor<boolean>;
} {
  const { namespace } = usePuzzleGame();
  const { rows, isLoading } = createQuery(() =>
    buildPuzzleMatchedCountSql({
      namespace,
      rating: args.rating(),
      halfWindow: args.halfWindow(),
      ownerId: args.myId(),
      historyFilter: args.historyFilter(),
      themes: args.themes(),
      currentPuzzleId: null,
    })
  );
  return {
    count: createMemo(() => Number(rows()[0]?.value ?? 0)),
    isLoading,
  };
}

function usePickOffset(
  args: FeedFilter & {
    readonly seed: Accessor<string>;
    readonly rating: Accessor<number>;
  }
) {
  const { total: localPuzzleTotal, isLoading: totalLoading } =
    useLocalPuzzleTotal(args.rating);
  const matched = useMatchedPuzzleCount(args);
  const pickOffset = createMemo(() =>
    resolvePuzzlePickOffset(args.seed(), matched.count())
  );
  return {
    pickOffset,
    localPuzzleTotal,
    countsLoading: () => totalLoading() || matched.isLoading(),
  };
}

type CandidateQueries = ReturnType<typeof usePuzzleCandidateQueries>;

function useNextPick(args: {
  readonly seed: Accessor<string>;
  readonly rating: Accessor<number>;
  readonly servesPlayed: Accessor<boolean>;
  readonly queries: CandidateQueries;
}) {
  const { banded, fallback, exhausted } = args.queries;
  return createMemo(() =>
    pickNextPuzzle({
      banded: { rows: banded.rows(), isLoading: banded.isLoading() },
      fallback: { rows: fallback.rows(), isLoading: fallback.isLoading() },
      exhausted: exhausted.rows(),
      rating: args.rating(),
      seed: args.seed(),
      servesPlayed: args.servesPlayed(),
    })
  );
}

function useNextPuzzleLoading(args: {
  readonly waiting: () => boolean;
  readonly queries: CandidateQueries;
  readonly myId: Accessor<string>;
  readonly puzzleId: Accessor<string | null>;
  readonly localPuzzleTotal: Accessor<number>;
  readonly poolReady: Accessor<boolean>;
  readonly online: () => boolean;
}): Accessor<boolean> {
  const { banded, fallback, exhausted } = args.queries;
  const readingSincePoolArrived = useReadingSincePoolArrived(args.poolReady);
  return createMemo(
    () =>
      args.waiting() ||
      (args.puzzleId() === null && readingSincePoolArrived()) ||
      computeNextPuzzleLoading({
        myId: args.myId(),
        banded: { rows: banded.rows(), isLoading: banded.isLoading() },
        fallback: { rows: fallback.rows(), isLoading: fallback.isLoading() },
        exhausted: {
          rows: exhausted.rows(),
          isLoading: exhausted.isLoading(),
        },
        puzzleId: args.puzzleId(),
        localPuzzleTotal: args.localPuzzleTotal(),
        poolReady: args.poolReady(),
        online: args.online(),
      })
  );
}

function useFeedFilter(): {
  readonly filter: FeedFilter;
  readonly profileLoading: Accessor<boolean>;
} {
  const myId = useMyId();
  const [config] = usePuzzleFeedConfig();
  const { profileRd, isLoading } = usePuzzleProfileRatings(myId);
  return {
    filter: {
      myId,
      historyFilter: () => config().historyFilter,
      themes: () => config().themes,
      halfWindow: createMemo(() => puzzleSelectionHalfWindow(profileRd())),
    },
    profileLoading: isLoading,
  };
}

export function useNextPuzzleId(args: {
  currentPuzzleId: Accessor<string | null>;
  seed: Accessor<string>;
  poolReady: Accessor<boolean>;
}): {
  puzzleId: Accessor<string | null>;
  rating: Accessor<number>;
  halfWindow: Accessor<number>;
  source: Accessor<PuzzlePickSource | null>;
  loading: Accessor<boolean>;
  bandedCount: Accessor<number>;
  fallbackCount: Accessor<number>;
  localPuzzleTotal: Accessor<number>;
} {
  const { status } = useSyncEngine();
  const { filter, profileLoading } = useFeedFilter();
  const { rating, isLoading: ratingLoading } = useEffectivePuzzleRating();
  const { pickOffset, localPuzzleTotal, countsLoading } = usePickOffset({
    ...filter,
    seed: args.seed,
    rating,
  });
  const { banded, fallback, exhausted } = usePuzzleCandidateQueries({
    ...filter,
    rating,
    currentPuzzleId: args.currentPuzzleId,
    pickOffset,
  });
  const pick = useNextPick({
    seed: args.seed,
    rating,
    servesPlayed: () => filter.historyFilter() !== 'neverSeen',
    queries: { banded, fallback, exhausted },
  });
  const puzzleId = createMemo(() => pick().puzzleId);
  const loading = useNextPuzzleLoading({
    waiting: () => ratingLoading() || profileLoading() || countsLoading(),
    queries: { banded, fallback, exhausted },
    myId: filter.myId,
    puzzleId,
    localPuzzleTotal,
    poolReady: args.poolReady,
    online: () => status().online,
  });

  return {
    puzzleId,
    rating,
    halfWindow: filter.halfWindow,
    source: createMemo(() => pick().source),
    loading,
    bandedCount: () => banded.rows().length,
    fallbackCount: () => fallback.rows().length,
    localPuzzleTotal,
  };
}
