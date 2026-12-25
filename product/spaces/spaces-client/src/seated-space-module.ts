import type { RoomSeat } from '@platform/room-client/room-actor';
import type { RoomCommand, RoomState } from '@platform/room-shared/types';
import { spaceDeviceClientId } from '@product/spaces-device-shared/space-presence-client-id';
import {
  SpaceDeviceCommand,
  UseSpaceDevice,
} from '@product/spaces-shared/space-device-control';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import type { SpaceRoomModule } from './space-module-context';

function withHostSeat(
  state: RoomState,
  myId: string,
  now: () => number
): RoomState {
  const seats = SpaceMembersRoomAttr.seats.from(state);
  const joinedAt = new Date(now()).toISOString();
  return {
    ...state,
    ...SpaceMembersRoomAttr.seats({ ...seats, [myId]: { joinedAt } }),
  };
}

function issuingDeviceId(command: RoomCommand, presenceId: string): string {
  const deviceId = spaceDeviceClientId(presenceId);
  return SpaceDeviceCommand.is(command.payload) &&
    command.payload.payload.clientId === deviceId
    ? deviceId
    : presenceId;
}

export function seatedSpaceModule(
  module: SpaceRoomModule,
  seat: () => RoomSeat,
  now: () => number
): SpaceRoomModule {
  return {
    ...module,
    decide: (state, command, identity) => {
      const { host, clientId } = seat();
      const result = module.decide(
        host ? withHostSeat(state, identity, now) : state,
        clientId === null
          ? command
          : { ...command, clientId: issuingDeviceId(command, clientId) },
        identity
      );
      return UseSpaceDevice.is(command.payload) && result.ok
        ? { ok: true, events: [] }
        : result;
    },
  };
}
