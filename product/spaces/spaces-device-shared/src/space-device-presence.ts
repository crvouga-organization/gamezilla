import type { Message } from '@platform/message-shared/message';
import type { RoomActor, RoomState } from '@platform/room-shared/types';
import {
  initialSpaceDeviceToken,
  SpaceDeviceControlAttr,
  SpaceDeviceControlChanged,
  SpaceDeviceRosterChanged,
} from './space-device-state';
import { isViewingSpaceClient } from './space-presence-client-id';

export function spaceDeviceRosterChanges(
  state: RoomState,
  roster: readonly RoomActor[]
): boolean {
  return (
    JSON.stringify(SpaceDeviceControlAttr.roster.from(state)) !==
    JSON.stringify(roster)
  );
}

export function spaceDevicePresenceEvents(
  state: RoomState,
  roster: readonly RoomActor[],
  token: string
): Message[] {
  const controls = { ...SpaceDeviceControlAttr.controls.from(state) };
  const initialized = new Set(SpaceDeviceControlAttr.initialized.from(state));
  const released = new Set(SpaceDeviceControlAttr.released.from(state));
  const events: Message[] = [SpaceDeviceRosterChanged({ roster })];
  for (const actor of roster) {
    if (
      !isViewingSpaceClient(actor.clientId) ||
      Object.hasOwn(controls, actor.id) ||
      released.has(actor.id)
    )
      continue;
    const nextToken = initialized.has(actor.id)
      ? token
      : initialSpaceDeviceToken(actor.clientId);
    controls[actor.id] = { clientId: actor.clientId, token: nextToken };
    events.push(
      SpaceDeviceControlChanged({
        memberId: actor.id,
        clientId: actor.clientId,
        token: nextToken,
      })
    );
  }
  return events;
}
