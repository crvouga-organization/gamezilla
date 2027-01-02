import type { Message } from '@platform/message-shared/message';
import type { LiveRoomRuntime } from '@platform/room-shared/runtime';
import {
  ROOM_ERROR_TYPE,
  type RoomCommand,
  type RoomModule,
  type RoomState,
} from '@platform/room-shared/types';
import { dinosaurMeetups } from '@product/spaces-device-shared/dinosaur-meetup';
import { spaceDeviceClientId } from '@product/spaces-device-shared/space-presence-client-id';
import { PreviewBoardTarget } from './board-target-preview';
import {
  PreviewPuzzlePath,
  ReleaseSpaceDevice,
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
  spaceDeviceControlFor,
  UseSpaceDevice,
  unwrapSpaceDeviceCommand,
} from './space-device-control';

import { SpaceMembersRoomAttr } from './space-members-messages';
import type { SpaceModule } from './space-module';

type Factory = NonNullable<
  RoomModule<RoomState, Message, Message, string>['live']
>['start'];

function broadcastPreview(
  ports: Parameters<Factory>[0],
  payload: Message,
  identity: string
): boolean {
  if (PreviewPuzzlePath.is(payload)) {
    ports.broadcast(payload, [identity]);
    return true;
  }
  if (PreviewBoardTarget.is(payload)) {
    ports.broadcast(payload);
    return true;
  }
  return false;
}

export function deviceControlledRuntime(create?: Factory): Factory {
  return (ports) => {
    const runtime = create?.(ports);
    const meetup = dinosaurMeetups(ports);
    let state: RoomState = {};
    const guarded: LiveRoomRuntime<RoomState, Message, string> = {
      ...(runtime?.recoverCommand === undefined
        ? {}
        : {
            recoverCommand: (current: RoomState, payload: Message) =>
              runtime?.recoverCommand?.(current, payload) ?? null,
          }),
      ...(runtime?.projectState === undefined
        ? {}
        : {
            projectState: (current: RoomState) =>
              runtime?.projectState?.(current) ?? current,
          }),
      stateChanged(current) {
        const key = SpaceDeviceControlAttr.controls.key;
        if (state[key] !== current[key])
          meetup.controlsChanged(
            (id) => spaceDeviceControlFor(current, id)?.clientId
          );
        state = current;
        runtime?.stateChanged(current);
      },
      presenceChanged(actors) {
        meetup.presence(actors);
        runtime?.presenceChanged?.(actors);
      },
      dispose() {
        meetup.dispose();
        runtime?.dispose();
      },
      receiveSignal(command, identity, actor) {
        const checked = unwrapSpaceDeviceCommand(state, command, identity, {
          actor,
        });
        if (checked.error !== null) return checked.error;
        if (meetup.handle(identity, checked.command.payload, actor?.clientId))
          return null;
        if (broadcastPreview(ports, checked.command.payload, identity))
          return null;
        if (runtime !== undefined)
          return runtime.receiveSignal(checked.command, identity, actor);
        return {
          type: ROOM_ERROR_TYPE.invalidCommand,
          reason: 'this room does not accept signals',
        };
      },
    };
    return guarded;
  };
}

type RoomSeat = { readonly host: boolean; readonly clientId: string | null };

export function withHostSeat(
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
  module: SpaceModule,
  seat: () => RoomSeat,
  now: () => number
): SpaceModule {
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
      return (UseSpaceDevice.is(command.payload) ||
        ReleaseSpaceDevice.is(command.payload)) &&
        result.ok
        ? { ok: true, events: [] }
        : result;
    },
  };
}
