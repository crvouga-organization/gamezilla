import { useNamedRoomRoster } from '@platform/room-client/room-clients-context';
import type { RoomActor } from '@platform/room-shared/types';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  isViewingSpaceClient,
  spaceDeviceClientId,
} from '@product/spaces-device-shared/space-presence-client-id';
import {
  SpaceDeviceControlAttr,
  UseSpaceDevice,
} from '@product/spaces-shared/space-device-control';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createMemo } from 'solid-js';
import { useSpaceOpenRoomEntry } from './space-open-rooms-store';
import {
  useSpaceRoomClientId,
  useSpaceRoomSessionId,
} from './space-room-context';
import { useSpaceDeviceTakeover } from './use-space-device-takeover';
import { useSpacePeople } from './use-space-people';
import {
  SPACE_ROOM_NAME,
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
  const guests = useSpacePeople(() =>
    online()
      ? disconnectedGuests(roster(), Object.keys(seats()), host(), memberId())
      : []
  );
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

export function useSpaceDeviceControl() {
  const memberId = useMyId();
  const clientId = useSpaceRoomClientId();
  const controls = useSpaceRoomSelector(SpaceDeviceControlAttr.controls.from);
  const connected = useSpaceRoomStatusField('isConnected');
  const synced = useSpaceRoomStatusField('isSynced');
  const roster = useNamedRoomRoster(SPACE_ROOM_NAME);
  const spaceId = useSpaceRoomSessionId();
  const entry = useSpaceOpenRoomEntry(() => spaceId() ?? '');
  const engine = useSyncEngine();
  const hasRoster = useSpaceRoomStatusField('hasRoster');
  const network = () => reachesServer(engine.status());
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
  const following = createMemo(() => {
    const current = control();
    const id = clientId();
    if (current === undefined || id === null) return false;
    return spaceDeviceClientId(current.clientId) !== spaceDeviceClientId(id);
  });
  const devices = createMemo(() => viewingDeviceIds(roster(), memberId()));
  return {
    control,
    pending: takeover.pending,
    failed: takeover.failed,
    following,
    online,
    network,
    ...useGuestConnections(online),
    controllerAbsent: () =>
      online() && following() && !devices().has(control()?.clientId ?? ''),
    takeControl: () => {
      const id = clientId();
      if (id === null || !online() || !following() || !devices().has(id))
        return;
      takeover.take(
        UseSpaceDevice({
          clientId: id,
          expectedToken: control()?.token ?? null,
        })
      );
    },
  };
}
