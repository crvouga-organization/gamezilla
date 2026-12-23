import type { SpaceDeviceControls } from '@product/spaces-device-shared/space-device-state';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import type { RoomActor } from '@platform/room-shared/types';

export type MemberDevices = {
  readonly count: number;
  readonly here: boolean;
  readonly controller: 'here' | 'other' | 'absent' | 'unknown';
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
    const owner = controls[id]?.clientId;
    const here =
      id === selfId && selfClientId !== null && !!clients?.has(selfClientId);
    return {
      count: clients?.size ?? 0,
      here,
      controller: !owner
        ? 'unknown'
        : !clients?.has(owner)
          ? 'absent'
          : here && owner === selfClientId
            ? 'here'
            : 'other',
    };
  };
}
