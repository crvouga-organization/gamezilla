import { useNamedRoomRoster } from '@platform/room-client/room-clients-context';
import type { RoomActor } from '@platform/room-shared/types';
import { useMyId } from '@product/auth-client/use-current-user';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import {
  ReleaseSpaceDevice,
  SpaceDeviceControlAttr,
  UseSpaceDevice,
} from '@product/spaces-shared/space-device-control';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createMemo } from 'solid-js';
import { useConfirmedAbsences } from './ids-through-drops';
import { useSpaceOpenRoomEntry } from './space-open-rooms-store';
import {
  useSpaceInControl,
  useSpaceRoomClientId,
  useSpaceRoomSessionId,
} from './space-room-context';
import { useSpaceDeviceTakeover } from './use-space-device-takeover';
import { useSpacePeople } from './use-space-people';
import {
  SPACE_ROOM_NAME,
  useSpaceReachesServer,
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from './use-space-room-selector';

export function disconnectedGuests(
  roster: readonly RoomActor[],
  seats: readonly string[],
  hostId: string | null,
  viewerId: string
): string[] {
  const present = new Set(roster.map((actor) => actor.id));
  if (!hostId || !present.has(hostId)) return [];
  return seats.filter(
    (id) => id !== viewerId && id !== hostId && !present.has(id)
  );
}

function useGuestConnections(online: () => boolean) {
  const memberId = useMyId();
  const roster = useNamedRoomRoster(SPACE_ROOM_NAME);
  const seats = useSpaceRoomSelector(SpaceMembersRoomAttr.seats.from);
  const host = useSpaceRoomSelector(SpaceMembersRoomAttr.hostMemberId.from);
  const controls = useSpaceRoomSelector(SpaceDeviceControlAttr.controls.from);
  const hostWaiting = () => {
    const hostId = host();
    if (!online() || !hostId || hostId === memberId()) return false;
    const owner = controls()[hostId];
    const hosts = roster().filter((actor) => actor.id === hostId);
    return (
      owner !== undefined &&
      hosts.length > 0 &&
      !hosts.some((actor) => actor.clientId === owner.clientId)
    );
  };
  const missing = createMemo(() =>
    online()
      ? disconnectedGuests(roster(), Object.keys(seats()), host(), memberId())
      : []
  );
  const guests = useSpacePeople(useConfirmedAbsences(missing, host));
  return {
    hostWaiting,
    offlineGuests: () =>
      guests()
        .map((person) => person.name)
        .join(', '),
  };
}

function viewingDeviceIds(
  roster: readonly RoomActor[],
  memberId: string
): Set<string> {
  return new Set(
    roster
      .filter(
        (actor) => actor.id === memberId && isViewingSpaceClient(actor.clientId)
      )
      .map((actor) => actor.clientId)
  );
}

function useDeviceControlActions(args: {
  readonly clientId: () => string | null;
  readonly online: () => boolean;
  readonly following: () => boolean;
  readonly token: () => string | null;
  readonly take: ReturnType<typeof useSpaceDeviceTakeover>['take'];
}) {
  return {
    takeControl: () => {
      const id = args.clientId();
      if (id === null || !args.online() || !args.following()) return;
      args.take(
        UseSpaceDevice({
          clientId: id,
          expectedToken: args.token(),
        })
      );
    },
    releaseControl: () => {
      const id = args.clientId();
      const token = args.token();
      if (id === null || !args.online() || args.following() || !token) return;
      args.take(
        ReleaseSpaceDevice({
          clientId: id,
          expectedToken: token,
        })
      );
    },
  };
}

export function useSpaceDeviceControl() {
  const memberId = useMyId();
  const clientId = useSpaceRoomClientId();
  const controls = useSpaceRoomSelector(SpaceDeviceControlAttr.controls.from);
  const releasedMembers = useSpaceRoomSelector(
    SpaceDeviceControlAttr.released.from
  );
  const connected = useSpaceRoomStatusField('isConnected');
  const synced = useSpaceRoomStatusField('isSynced');
  const roster = useNamedRoomRoster(SPACE_ROOM_NAME);
  const spaceId = useSpaceRoomSessionId();
  const entry = useSpaceOpenRoomEntry(() => spaceId() ?? '');
  const hasRoster = useSpaceRoomStatusField('hasRoster');
  const network = useSpaceReachesServer();
  const viewing = () => {
    const id = clientId();
    return id !== null && isViewingSpaceClient(id);
  };
  const online = () =>
    network() && viewing() && connected() && synced() && hasRoster();
  const takeover = useSpaceDeviceTakeover(() =>
    online() ? (entry()?.room ?? null) : null
  );
  const control = createMemo(() => controls()[memberId()]);
  const controlReleased = createMemo(() =>
    releasedMembers().includes(memberId())
  );
  const inControl = useSpaceInControl(() => spaceId() ?? '');
  const following = () => viewing() && !inControl();
  const devices = createMemo(() => viewingDeviceIds(roster(), memberId()));
  return {
    control,
    controlReleased,
    multiDevice: () => devices().size > 1,
    pending: takeover.pending,
    failed: takeover.failed,
    following,
    online,
    network,
    ...useGuestConnections(online),
    controllerAbsent: () =>
      online() &&
      following() &&
      !controlReleased() &&
      !devices().has(control()?.clientId ?? ''),
    ...useDeviceControlActions({
      clientId,
      online,
      following,
      token: () => control()?.token ?? null,
      take: takeover.take,
    }),
  };
}
