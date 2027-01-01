import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import type { ContentSubject } from '@product/puzzle-draft-client/content-places';
import type { useContentPages } from '@product/puzzle-draft-client/use-content-pages';
import { type Accessor, createMemo, onCleanup } from 'solid-js';
import { createContentPlanMemo } from './content-subscription-plan';
import { isTransientConnectionError } from './content-sync-error';
import { puzzlePackDailyChoice } from './puzzle-pack-daily';
import { useContentPlanSubscriptions } from './use-content-subscriptions';
import { useUtcToday } from './use-daily-results';
import type { useContentAttempts } from './use-puzzle-pack-attempts';
import {
  useBuiltInPacksReady,
  type usePuzzlePacksLibrary,
} from './use-puzzle-packs-library';

type Start = {
  readonly gameId: Accessor<string>;
  readonly game: Accessor<PuzzlePacks>;
  readonly linkedDay: Accessor<number | null>;
  readonly dailyOnly?: boolean;
  readonly content: ReturnType<typeof usePuzzlePacksLibrary>;
  readonly play: ReturnType<typeof useContentAttempts>;
  readonly pages: ReturnType<typeof useContentPages>;
  readonly subject: Accessor<ContentSubject>;
};

export function useContentStart(input: Start) {
  const { gameId, content, play, pages, subject } = input;
  const engine = useSyncEngine();
  const today = useUtcToday();
  const dailyEditionIds = createMemo(() =>
    [today(), input.linkedDay()].flatMap((day) => {
      if (day === null) return [];
      const choice = puzzlePackDailyChoice(
        content.library(),
        gameId(),
        input.game(),
        day
      );
      return choice?.item.revisionId ?? [];
    })
  );
  const selection = createMemo(() => ({
    gameId: gameId(),
    subject: subject(),
    content: content.library(),
    play: play.library(),
    pages,
    dailyEditionIds: dailyEditionIds(),
  }));
  const plans = createContentPlanMemo();
  onCleanup(() => plans.clear());
  const ready = useContentPlanSubscriptions(
    () => plans.subscription(selection()),
    // The daily edition is already a primary request. Only the pack browser
    // needs to fetch the rest of the catalogue in the background.
    () => (input.dailyOnly ? [] : plans.preload(selection()))
  );
  const packsReady = useBuiltInPacksReady(
    gameId,
    ready,
    content.library,
    dailyEditionIds
  );
  const syncError = (): string | null => {
    const error = engine.status().lastError;
    return isTransientConnectionError(error) ? null : error;
  };
  const started = createMemo<boolean>(
    (was) =>
      was === true ||
      ready() ||
      content.library().documents.length > 0 ||
      play.library().attempts.length > 0 ||
      !engine.status().online ||
      syncError() !== null
  );
  const fetching = () =>
    !packsReady() && engine.status().online && syncError() === null;
  return { started, fetching };
}
