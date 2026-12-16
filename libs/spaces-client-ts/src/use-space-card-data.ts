import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { storedText } from '@libs/moderation-shared-ts/user-written';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useSyncedProfiles } from '@libs/profile-client-ts/use-synced-profiles';
import type { SpaceCardData } from '@pkgs/collab-ui-client-ts/space-directory';
import { type Accessor, createMemo } from 'solid-js';
import { useGamesRegistry } from './games-registry-context';
import { useOpenSpacePeople } from './use-open-space-presence';
import { useIsSpaceOpenLocally } from './use-open-space-session-ids';
import { useSpaceAccess } from './use-space-can';
import { SpaceField } from './use-space-column';
import { useSpaceIdentity } from './use-space-display-title';
import { useSpaceHostUsername } from './use-space-host-username';
import { useSpacePeople, useSpacePerson } from './use-space-people';

export type SpaceCardRead = SpaceCardData & {
  readonly stopped: boolean;
  readonly loading: boolean;
};

function useSpaceCardPeople(
  spaceId: Accessor<string>,
  hostId: Accessor<string | null>
) {
  const present = useOpenSpacePeople(spaceId);
  const games = useGamesRegistry();
  const guestIds = createMemo(
    () =>
      present
        .people()
        .map((person) => person.id)
        .filter((id) => id !== hostId()),
    { equals: (a, b) => a.join('\n') === b.join('\n') }
  );
  useSyncedProfiles(guestIds);
  const game = createMemo(() => {
    const id = present.selectedGameId();
    return id === null ? undefined : games.find((each) => each.id === id);
  });
  const gameTitle = createMemo(() => {
    const playing = game();
    if (playing === undefined) return null;
    return playing.mode?.game ?? playing.presentation?.name() ?? playing.title;
  });
  return {
    guests: useSpacePeople(guestIds),
    hostHere: createMemo(() =>
      present.people().some((person) => person.id === hostId())
    ),
    gameTitle,
    gameId: () => game()?.id ?? null,
    isLoading: present.isLoading,
  };
}

function useSpaceCardCapabilities(
  can: ReturnType<typeof useSpaceAccess>['can'],
  stopped: Accessor<boolean>
) {
  const stop = can(PERMISSION.spacesStop);
  const leave = can(PERMISSION.spacesLeave);
  const rename = can(PERMISSION.spacesRename);
  return () => {
    const canStop = !stopped() && stop();
    return {
      canStop,
      canLeave: !stopped() && !canStop && leave(),
      canRename: !stopped() && rename(),
    };
  };
}

export function useSpaceCardData(
  spaceId: Accessor<string>
): Accessor<SpaceCardRead> {
  const { title, host, space } = useSpaceIdentity(spaceId);
  const stoppedAt = space.column(SpaceField.stoppedAt);
  const createdAt = space.column(SpaceField.createdAt);
  const hostPerson = useSpacePerson(() => host()?.profileId ?? null);
  const hostUsername = useSpaceHostUsername(spaceId);
  const isOpen = useIsSpaceOpenLocally(spaceId);
  const { presence, can } = useSpaceAccess(spaceId);
  const people = useSpaceCardPeople(
    spaceId,
    space.column(SpaceField.hostMemberId)
  );
  const myId = useMyId();
  const capabilitiesOf = useSpaceCardCapabilities(
    can,
    () => stoppedAt() !== null
  );
  return createMemo((): SpaceCardRead => {
    const stopped = stoppedAt() !== null;
    const currentPresence = presence();
    const hostedByViewer = myId().length > 0 && host()?.profileId === myId();
    const capabilities = capabilitiesOf();
    return {
      spaceId: spaceId(),
      title: title(),
      host: hostPerson(),
      hostUsername: storedText(hostUsername.username()),
      badge: stopped ? 'none' : isOpen() ? 'current' : 'live',
      active: currentPresence.status === 'active',
      hostedByViewer,
      viewerId: myId().length > 0 ? myId() : undefined,
      hostHere: people.hostHere(),
      guests: people.guests(),
      gameTitle: people.gameTitle(),
      gameId: people.gameId(),
      startedAt: createdAt(),
      ...capabilities,
      stopped,
      loading:
        space.isLoading() ||
        hostUsername.isLoading() ||
        (host() !== null && hostPerson() === null) ||
        people.isLoading(),
    };
  });
}
