import { useClock } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { utcDayOf } from '@platform/turn-game-shared/daily-puzzles';
import {
  useLiveSocket,
  useServerIsNeeded,
} from '@product/app-env-client/server-need';
import type { PuzzlePoolRange } from '@product/game-puzzle-shared/pool-ratings';
import {
  puzzleNearestRating,
  puzzlePoolRangesForRating,
} from '@product/game-puzzle-shared/pool-ratings';
import type { PuzzleFeedConfig } from '@product/game-puzzle-shared/puzzle-feed-config';
import { puzzlePoolQuestions } from '@product/puzzle-import-shared/puzzle-questions';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { useEffectivePuzzleRatingFor } from './use-effective-puzzle-rating';

function rangesKey(ranges: readonly PuzzlePoolRange[]): string {
  return ranges.map((r) => `${r.ratingMin}-${r.ratingMax}`).join(',');
}

export function usePuzzleFeedSubscription(
  config: Accessor<PuzzleFeedConfig>
): Accessor<boolean> {
  useLiveSocket('puzzle-feed', useServerIsNeeded());
  const sync = useSyncEngineInstance();
  const day = utcDayOf(useClock().now());
  const { namespace } = usePuzzleGame();
  const { rating, isLoading } = useEffectivePuzzleRatingFor(config);
  const ranges = createMemo(() => puzzlePoolRangesForRating(rating()), {
    equals: (a, b) => rangesKey(a) === rangesKey(b),
  });
  const nearestRating = createMemo(() => puzzleNearestRating(rating()));
  const [poolReady, setPoolReady] = createSteadySignal(
    () => [ranges(), nearestRating()],
    () => false
  );
  createSteadyEffect(
    () => (isLoading() ? null : { bands: ranges(), nearest: nearestRating() }),
    (settled) => {
      if (settled === null) return;
      const handle = sync.subscribeQueries(
        puzzlePoolQuestions(namespace, settled, day)
      );
      let live = true;
      void handle.ready.then((ready) => {
        if (live && ready) setPoolReady(true);
      });
      return () => {
        live = false;
        handle.unsubscribe();
      };
    }
  );
  return poolReady;
}
