import type { RoomState } from '@platform/room-shared/types';
import { useMyId } from '@product/auth-client/use-current-user';
import { spaceDeviceCanControl } from '@product/spaces-device-shared/space-device-in-control';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import { useSpaceOpenRoomEntry } from './space-open-rooms-store';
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
  if (!spaceDeviceCanControl(state, memberId, clientId))
    throw new Error('Use this device before changing the game.');
  if (!SpaceDeviceControlAttr.initialized.from(state).includes(memberId))
    return undefined;
  return control;
}

export function useSpaceMutationControl() {
  const memberId = useMyId();
  const clientId = useSpaceRoomClientId();
  const spaceId = useSpaceRoomSessionId();
  const entry = useSpaceOpenRoomEntry(() => spaceId() ?? '');
  const state = useSpaceRoomSelector((room) => room);
  return async <A>(args: A, online: boolean): Promise<A> => {
    const space = spaceId();
    const actor = memberId();
    const device = clientId();
    const active = entry();
    const sameSession = () =>
      space === spaceId() && actor === memberId() && device === clientId();
    let control = mutationControl(state(), actor, device);
    if (online && active && control === undefined && device !== null) {
      await active.room.whenReady({ timeoutMs: 10000 });
      if (!active.isCurrent() || !sameSession())
        throw new Error('Use this device before changing the game.');
      control = mutationControl(active.room.state.read(), actor, device);
    }
    return {
      ...(space === null ? {} : { spaceId: space }),
      ...args,
      ...(control === undefined
        ? {}
        : {
            spaceControl: { clientId: control.clientId, token: control.token },
          }),
    };
  };
}
