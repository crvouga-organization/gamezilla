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

export function memberConnection(
  member: {
    readonly here: boolean;
    readonly isYou: boolean;
    readonly isHost: boolean;
    readonly devices: MemberDevices;
  },
  room: {
    readonly live: boolean;
    readonly online: boolean;
    readonly hostHere: boolean;
  }
): MemberConnection {
  const here =
    member.here || (member.isYou && member.devices.connected.length > 0);
  if (room.live && here) return member.devices;
  if (member.isYou) return room.online ? 'unknown' : null;
  return room.live && (room.hostHere || member.isHost) ? null : 'unknown';
}
