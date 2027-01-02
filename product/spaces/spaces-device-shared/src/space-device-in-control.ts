import type { RoomState } from '@platform/room-shared/types';
import {
  type SpaceDeviceControl,
  SpaceDeviceControlAttr,
  spaceDeviceControlFor,
} from './space-device-state';
import { isViewingSpaceClient } from './space-presence-client-id';

export function spaceDeviceInControl(
  control: SpaceDeviceControl | undefined,
  clientId: string | null
): boolean {
  return (
    clientId !== null &&
    isViewingSpaceClient(clientId) &&
    control?.clientId === clientId
  );
}

export function spaceDeviceCanControl(
  state: RoomState,
  memberId: string,
  clientId: string | null
): boolean {
  const control = spaceDeviceControlFor(state, memberId);
  if (control === undefined)
    return !SpaceDeviceControlAttr.initialized.from(state).includes(memberId);
  return spaceDeviceInControl(control, clientId);
}

export function spaceDeviceReleased(
  state: RoomState,
  memberId: string
): boolean {
  return SpaceDeviceControlAttr.released.from(state).includes(memberId);
}
