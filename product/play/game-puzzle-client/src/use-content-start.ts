import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import type { ContentSubject } from '@product/puzzle-draft-client/content-places';
import type { useContentPages } from '@product/puzzle-draft-client/use-content-pages';
import { type Accessor, createMemo, onCleanup } from 'solid-js';
import { dailyPackChoice } from './content-daily-puzzle';
import { createContentPlanMemo } from './content-subscription-plan';
import { isTransientConnectionError } from './content-sync-error';
import type { useContentAttempts } from './use-content-attempts';
import {
  useBuiltInPacksReady,
  type useContentLibrary,
} from './use-content-library';
import { useContentPlanSubscriptions } from './use-content-subscriptions';
import { useUtcToday } from './use-daily-results';

type Start = {
  readonly gameId: Accessor<string>;
  readonly game: Accessor<PuzzleContent>;
  readonly linkedDay: Accessor<number | null>;
  readonly content: ReturnType<typeof useContentLibrary>;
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
      const choice = dailyPackChoice(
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
    () => plans.preload(selection())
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
