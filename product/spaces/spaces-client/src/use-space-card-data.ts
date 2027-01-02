import { useMyId } from '@product/auth-client/use-current-user';
import type {
  SpaceCardData,
  SpaceCardModeKind,
  SpaceCardStatusKind,
} from '@product/collab-ui-client/space-directory';
import { storedText } from '@product/moderation-shared/stored-text';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { GAME_HOME_SCREEN } from '@product/spaces-shared/games-room-attributes';
import { type Accessor, createMemo } from 'solid-js';
import { useGamesRegistry } from './games-registry-context';
import { useOptionalSpaceOpenRooms } from './space-open-rooms-store';
import { useOpenSpacePeople } from './use-open-space-presence';
import { useSpaceAccess } from './use-space-can';
import { SpaceField } from './use-space-column';
import { useSpaceIdentity } from './use-space-display-title';
import { useSpacePeople, useSpacePerson } from './use-space-people';

export type SpaceCardRead = SpaceCardData & {
  readonly stopped: boolean;
  readonly loading: boolean;
};

const KNOWN_MODES: Readonly<Record<string, SpaceCardModeKind>> = {
  'vs-human': 'vs-human',
  'vs-bot': 'vs-bot',
  multiplayer: 'multiplayer',
  tournaments: 'tournaments',
  puzzle: 'puzzle',
  'puzzle-library': 'puzzle-library',
  daily: 'daily',
  classroom: 'classroom',
  history: 'history',
  settings: 'settings',
};

function resolveModeKind(screen: string): SpaceCardModeKind | null {
  return Object.hasOwn(KNOWN_MODES, screen)
    ? (KNOWN_MODES[screen] ?? null)
    : null;
}

function resolveStatusKind(args: {
  readonly live: boolean;
  readonly heldGameId: string | null;
  readonly hasActiveLesson: boolean;
  readonly activeGameId: string | null;
  readonly allIdle: boolean;
}): SpaceCardStatusKind | undefined {
  if (!args.live) return undefined;
  if (args.heldGameId !== null) return 'playing';
  if (args.hasActiveLesson) return 'lesson';
  if (args.allIdle) return 'idle';
  if (args.activeGameId !== null) return 'ready';
  return 'choosing';
}

function useSpaceCardPeople(
  spaceId: Accessor<string>,
  hostId: Accessor<string | null>
) {
  const present = useOpenSpacePeople(spaceId);
  const games = useGamesRegistry();
  const guestIds = createMemo(
    () => {
      const host = hostId();
      if (host === null) return [];
      return present
        .people()
        .map((person) => person.id)
        .filter((id) => id !== host);
    },
    { equals: (a, b) => a.join('\n') === b.join('\n') }
  );
  useSyncedProfiles(guestIds);
  const activeGameId = createMemo(() => {
    const held = present.heldGameId();
    if (held !== null) return held;
    if (present.selectedScreen() === GAME_HOME_SCREEN) return null;
    return present.selectedGameId();
  });
  const game = createMemo(() => {
    const id = activeGameId();
    return id === null ? undefined : games.find((each) => each.id === id);
  });
  const gameTitle = createMemo(() => {
    const playing = game();
    if (playing === undefined) return null;
    return playing.mode?.game ?? playing.presentation?.name() ?? playing.title;
  });
  const modeKind = createMemo(() =>
    present.live() ? resolveModeKind(present.selectedScreen()) : null
  );
  const modeLabel = createMemo(() =>
    present.live() && modeKind() === null ? (game()?.mode?.name ?? null) : null
  );
  const statusKind = createMemo(() =>
    resolveStatusKind({
      live: present.live(),
      heldGameId: present.heldGameId(),
      hasActiveLesson: present.hasActiveLesson(),
      activeGameId: activeGameId(),
      allIdle: present.allIdle(),
    })
  );
  return {
    guests: useSpacePeople(guestIds),
    hostHere: createMemo(() =>
      present.people().some((person) => person.id === hostId())
    ),
    gameTitle,
    gameId: () => game()?.id ?? null,
    modeKind,
    modeLabel,
    statusKind,
    controlState: present.controlState,
    realtime: present.live,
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
  const { title, host, space, hostRow } = useSpaceIdentity(spaceId);
  const stoppedAt = space.column(SpaceField.stoppedAt);
  const createdAt = space.column(SpaceField.createdAt);
  const hostPerson = useSpacePerson(() => host()?.profileId ?? null, hostRow);
  const { presence, can } = useSpaceAccess(spaceId);
  const rooms = useOptionalSpaceOpenRooms();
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
    const active = presence().status === 'active';
    const hostedByViewer = myId().length > 0 && host()?.profileId === myId();
    const capabilities = capabilitiesOf();
    return {
      spaceId: spaceId(),
      title: title(),
      host: hostPerson(),
      hostUsername: storedText(hostRow.row()?.username),
      badge: stopped ? 'none' : active ? 'current' : 'live',
      active,
      hostedByViewer,
      viewerId: myId().length > 0 ? myId() : undefined,
      hostHere: people.hostHere(),
      guests: people.guests(),
      gameTitle: people.gameTitle(),
      gameId: people.gameId(),
      modeKind: people.modeKind(),
      modeLabel: people.modeLabel(),
      statusKind: people.statusKind(),
      controlState: people.controlState(),
      realtime: people.realtime(),
      previewSubscribed: rooms?.previewIds().has(spaceId()) ?? false,
      startedAt: createdAt(),
      ...capabilities,
      stopped,
      loading:
        space.isLoading() ||
        (host() !== null && hostPerson() === null) ||
        people.isLoading(),
    };
  });
}
