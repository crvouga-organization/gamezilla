import type { RoomActor } from '@platform/room-shared/types';
import { spaceDeviceInControl } from '@product/spaces-device-shared/space-device-in-control';
import type { SpaceDeviceControls } from '@product/spaces-device-shared/space-device-state';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';

import { type SpaceDeviceKind, sessionDeviceKind } from './space-device-kind';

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
