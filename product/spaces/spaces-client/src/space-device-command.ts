import type { RoomStatus } from '@platform/room-client/room-client';
import type {
  RoomCommandPayload,
  RoomState,
} from '@platform/room-shared/types';
import { initialSpaceDeviceToken } from '@product/spaces-device-shared/space-device-state';
import {
  isSpaceDevicePassiveCommand,
  ReleaseSpaceDevice,
  SpaceDeviceCommand,
  spaceDeviceControlFor,
  UseSpaceDevice,
} from '@product/spaces-shared/space-device-control';

export { spaceDeviceCanControl } from '@product/spaces-device-shared/space-device-in-control';

export function prepareSpaceDeviceCommand(
  state: RoomState,
  payload: RoomCommandPayload,
  {
    memberId,
    clientId,
    status,
  }: { memberId: string; clientId: string; status: RoomStatus }
): RoomCommandPayload | null {
  if (UseSpaceDevice.is(payload) || ReleaseSpaceDevice.is(payload)) {
    return status.isConnected && status.isSynced ? payload : null;
  }
  if (isSpaceDevicePassiveCommand(payload) || SpaceDeviceCommand.is(payload))
    return payload;
  const control = spaceDeviceControlFor(state, memberId);
  return SpaceDeviceCommand({
    clientId,
    token: control?.token ?? initialSpaceDeviceToken(clientId),
    command: payload,
  });
}
