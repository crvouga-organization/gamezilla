import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { LINKED_DAILY_PARAM } from '@libs/game-puzzle-daily-shared-ts/daily-puzzle-link';
import { spaceGameHref } from '@libs/spaces-client-ts/space-routes';
import { useHostedSpaceId } from '@libs/spaces-client-ts/use-hosted-space-id';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { type Accessor, createEffect, createSignal, untrack } from 'solid-js';
import { type PuzzleLinkOpening, useOwnSpace } from './use-puzzle-link-opening';

export function useDailyPackOpening(
  gameId: string,
  number: number
): {
  readonly opening: Accessor<PuzzleLinkOpening>;
  readonly retry: () => void;
} {
  const router = useRouter();
  const hosted = useHostedSpaceId(useMyId());
  const ownSpace = useOwnSpace(hosted);
  const [opening, setOpening] = createSignal<PuzzleLinkOpening>({
    kind: 'opening',
  });
  const [tries, setTries] = createSignal(0);
  createEffect(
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
          if (live) setOpening({ kind: 'offline' });
        }
      );
      return () => {
        live = false;
      };
    }
  );
  return { opening, retry: () => setTries((count) => count + 1) };
}
