import type { RoomActor } from '@platform/room-shared/types';
import { spaceDeviceInControl } from '@product/spaces-device-shared/space-device-in-control';
import type { SpaceDeviceControls } from '@product/spaces-device-shared/space-device-state';
import {
  isViewingSpaceClient,
  type SpaceDeviceKind,
  sessionDeviceKind,
} from '@product/spaces-device-shared/space-presence-client-id';

export type MemberDevices = {
  readonly connected: readonly {
    readonly kind?: SpaceDeviceKind | undefined;
    readonly here: boolean;
    readonly inControl: boolean | null;
  }[];
  readonly controllerAbsent: boolean;
};

export function memberDevices(
  roster: readonly RoomActor[],
  controls: SpaceDeviceControls,
  selfId: string,
  selfClientId: string | null
) {
  const groups = new Map<string, Set<string>>();
  for (const actor of roster) {
    if (!isViewingSpaceClient(actor.clientId)) continue;
    const clients = groups.get(actor.id) ?? new Set<string>();
    clients.add(actor.clientId);
    groups.set(actor.id, clients);
  }
  return (id: string): MemberDevices => {
    const clients = groups.get(id);
    const control = controls[id];
    return {
      connected: [...(clients ?? [])].sort().map((client) => ({
        kind: sessionDeviceKind(client),
        here: id === selfId && client === selfClientId,
        inControl: control ? spaceDeviceInControl(control, client) : null,
      })),
      controllerAbsent: !!control && !clients?.has(control.clientId),
    };
  };
}

export type MemberConnection = MemberDevices | 'unknown' | null;

type RoomConnection = {
  readonly live: boolean;
  readonly online: boolean;
  readonly hostHere: boolean;
  readonly clientId: string | null;
};

function ownConnection(
  devices: MemberDevices,
  room: RoomConnection
): MemberConnection {
  if (!room.online) return null;
  if (!room.live) return 'unknown';
  if (devices.connected.length > 0) return devices;
  if (room.clientId === null) return 'unknown';
  const thisDevice = {
    kind: sessionDeviceKind(room.clientId),
    here: true,
    inControl: null,
  };
  return { connected: [thisDevice], controllerAbsent: false };
}

export function memberConnection(
  member: {
    readonly here: boolean;
    readonly isYou: boolean;
    readonly isHost: boolean;
    readonly devices: MemberDevices;
  },
  room: RoomConnection
): MemberConnection {
  if (room.live && member.here) return member.devices;
  if (member.isYou) return ownConnection(member.devices, room);
  return room.live && (room.hostHere || member.isHost) ? null : 'unknown';
}
