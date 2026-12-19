import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { SpaceDeviceControlAttr } from '@libs/spaces-device-shared-ts/space-device-state';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import {
  useSpaceRoomClientId,
  useSpaceRoomSessionId,
} from './space-room-context';
import { useSpaceRoomSelector } from './use-space-room-selector';

export function mutationControl(
  state: RoomState,
  memberId: string,
  clientId: string | null
) {
  const control = SpaceDeviceControlAttr.controls.from(state)[memberId];
  if (control !== undefined && control.clientId !== clientId)
    throw new Error('Use this device before changing the game.');
  if (!SpaceDeviceControlAttr.initialized.from(state).includes(memberId))
    return undefined;
  return control;
}

export function useSpaceMutationControl() {
  const memberId = useMyId();
  const clientId = useSpaceRoomClientId();
  const spaceId = useSpaceRoomSessionId();
  const state = useSpaceRoomSelector((room) => room);
  return <A>(args: A): A => {
    const control = mutationControl(state(), memberId(), clientId());
    return {
      ...(spaceId() === null ? {} : { spaceId: spaceId() }),
      ...args,
      ...(control === undefined
        ? {}
        : {
            spaceControl: { clientId: control.clientId, token: control.token },
          }),
    };
  };
}
