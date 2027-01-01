import { createSteadyEffect } from '@platform/clock-client/steady';
import { useMyId } from '@product/auth-client/use-current-user';
import type { SpaceCardData } from '@product/collab-ui-client/space-directory';
import { type Accessor, createMemo, createSignal, mapArray } from 'solid-js';
import {
  type LocalSoloSpaces,
  useOptionalLocalSoloSpaces,
} from './local-solo-spaces';
import type { SpacesLobbyStatus } from './spaces-lobby-view';
import { useHostedSpaceCount } from './use-hosted-space-count';
import { useJoinableLiveSpaceIds } from './use-joinable-live-space-ids';
import { useOnlineSpaceIds } from './use-online-space-ids';
import { useOpenSpaceSessionIds } from './use-open-space-session-ids';
import { type SpaceCardRead, useSpaceCardData } from './use-space-card-data';

export type SpacesLobbyRead = {
  readonly status: Accessor<SpacesLobbyStatus>;
  readonly hostedCount: Accessor<number>;
  readonly spaces: Accessor<readonly SpaceCardData[]>;
};

function sortCurrentSpacesFirst(
  spaceIds: readonly string[],
  openSet: ReadonlySet<string>
): string[] {
  return [...spaceIds].sort((a, b) => {
    const aOpen = openSet.has(a) ? 0 : 1;
    const bOpen = openSet.has(b) ? 0 : 1;
    return aOpen - bOpen;
  });
}

function unjoinedCandidateSpaceIds(
  cards: readonly Accessor<SpaceCardRead>[],
  hostedIds: ReadonlySet<string>
): readonly string[] {
  return cards
    .map((card) => card())
    .filter(
      (card) =>
        !card.loading &&
        !card.stopped &&
        !card.active &&
        !hostedIds.has(card.spaceId)
    )
    .map((card) => card.spaceId);
}

function visibleLobbySpaces(
  cards: readonly Accessor<SpaceCardRead>[],
  hostedIds: ReadonlySet<string>,
  onlineIds: ReadonlySet<string>,
  solo: LocalSoloSpaces | null
): readonly SpaceCardData[] {
  return cards
    .map((card) => card())
    .filter((card) => {
      if (card.loading || card.stopped) return false;
      return (
        hostedIds.has(card.spaceId) ||
        card.active ||
        onlineIds.has(card.spaceId)
      );
    })
    .map((card) => {
      const hostedByViewer = hostedIds.has(card.spaceId);
      return {
        ...card,
        hostedByViewer,
        localOnly:
          hostedByViewer &&
          solo?.ready() === true &&
          solo.isActiveLocal(card.spaceId) &&
          !solo.isSharing(card.spaceId),
        canStop: hostedByViewer || card.canStop === true,
        canRename: hostedByViewer || card.canRename === true,
        canLeave: hostedByViewer ? false : card.canLeave === true,
      };
    });
}

export function useSpacesLobby(): SpacesLobbyRead {
  const memberId = useMyId();
  const solo = useOptionalLocalSoloSpaces();
  const hosted = useHostedSpaceCount();
  const joinable = useJoinableLiveSpaceIds();
  const open = useOpenSpaceSessionIds();
  const orderedIds = createMemo(() =>
    sortCurrentSpacesFirst(joinable.spaceIds(), new Set(open.spaceIds()))
  );
  const cards = mapArray(orderedIds, (spaceId) =>
    useSpaceCardData(() => spaceId)
  );
  const [settledMember, setSettledMember] = createSignal<string | null>(null);
  const baseReady = (): boolean =>
    memberId().length > 0 &&
    !hosted.isLoading() &&
    !joinable.isLoading() &&
    !open.isLoading();
  const cardsReady = (): boolean =>
    baseReady() && !cards().some((card) => card().loading);
  const unjoinedIds = createMemo(() =>
    unjoinedCandidateSpaceIds(cards(), joinable.hostedIds())
  );
  const online = useOnlineSpaceIds(unjoinedIds, () => !cardsReady());
  const readyNow = (): boolean => cardsReady() && !online.isLoading();
  createSteadyEffect(
    () => ({ ready: readyNow(), member: memberId() }),
    ({ ready, member }) => {
      if (ready && member.length > 0) setSettledMember(member);
    }
  );
  return {
    status: () =>
      readyNow() || (baseReady() && settledMember() === memberId())
        ? 'ready'
        : 'loading',
    hostedCount: hosted.count,
    spaces: createMemo(() =>
      visibleLobbySpaces(
        cards(),
        joinable.hostedIds(),
        online.onlineIds(),
        solo
      )
    ),
  };
}
