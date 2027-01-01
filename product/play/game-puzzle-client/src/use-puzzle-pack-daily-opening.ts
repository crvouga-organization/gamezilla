import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useMyId } from '@product/auth-client/use-current-user';
import { LINKED_DAILY_PARAM } from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { spaceGameHref } from '@product/spaces-client/space-routes';
import { useHostedSpaceId } from '@product/spaces-client/use-hosted-space-id';
import { type Accessor, createSignal, untrack } from 'solid-js';
import { type PuzzleLinkOpening, useOwnSpace } from './use-puzzle-link-opening';

export function usePuzzlePackDailyOpening(
  gameId: string,
  number: number
): {
  readonly opening: Accessor<PuzzleLinkOpening>;
  readonly retry: () => void;
} {
  const router = useRouter();
  const sync = useSyncEngine();
  const hosted = useHostedSpaceId(useMyId());
  const ownSpace = useOwnSpace(hosted);
  const [opening, setOpening] = createSignal<PuzzleLinkOpening>({
    kind: 'opening',
  });
  const [tries, setTries] = createSignal(0);
  createSteadyEffect(
    () => [hosted.ready(), tries()] as const,
    ([ready]) => {
      if (!ready) return;
      let live = true;
      setOpening({ kind: 'opening' });
      void untrack(() => ownSpace()).then(
        (space) => {
          if (!live) return;
          if (typeof space !== 'string') setOpening(space);
          else
            router.replace(
              spaceGameHref(space, gameId, {
                [LINKED_DAILY_PARAM]: String(number),
              })
            );
        },
        () => {
          if (live)
            setOpening({
              kind: sync.getStatus().online ? 'failed' : 'offline',
            });
        }
      );
      return () => {
        live = false;
      };
    }
  );
  return { opening, retry: () => setTries((count) => count + 1) };
}
