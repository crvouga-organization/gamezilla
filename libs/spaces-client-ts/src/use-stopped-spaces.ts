import type { SpaceCardData } from '@pkgs/collab-ui-client-ts/space-directory';
import { type Accessor, createMemo, mapArray } from 'solid-js';
import { useSpaceCardData } from './use-space-card-data';
import { useStoppedSpaceIds } from './use-stopped-space-ids';

export function useStoppedSpacesState(): {
  readonly spaces: Accessor<readonly SpaceCardData[]>;
  readonly isLoading: Accessor<boolean>;
} {
  const stopped = useStoppedSpaceIds();
  const cards = mapArray(stopped.spaceIds, (spaceId) =>
    useSpaceCardData(() => spaceId)
  );
  return {
    isLoading: () =>
      stopped.isLoading() || cards().some((card) => card().loading),
    spaces: createMemo(() =>
      cards()
        .map((card) => card())
        .filter((card) => !card.loading && card.stopped)
        .map((card) => ({ ...card, hostedByViewer: true }))
    ),
  };
}

export function useStoppedSpaces(): Accessor<readonly SpaceCardData[]> {
  return useStoppedSpacesState().spaces;
}
