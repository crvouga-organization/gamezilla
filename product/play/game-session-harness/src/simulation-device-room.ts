import { present } from '@platform/assert-shared/present';
import type { connectRoomSimulation } from '@product/game-session-client/room-simulation-session';
import {
  isSpaceDevicePassiveCommand,
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
} from '@product/spaces-shared/space-device-control';

type Room = Parameters<typeof connectRoomSimulation>[0]['room'];

export function simulationDeviceCommand(
  state: ReturnType<Room['state']['read']>,
  identity: string,
  clientId: string,
  command: Parameters<Room['live']['send']>[0]
) {
  return isSpaceDevicePassiveCommand(command)
    ? command
    : SpaceDeviceCommand({
        clientId,
        token: present(
          SpaceDeviceControlAttr.controls.from(state)[identity],
          'connected device control'
        ).token,
        command,
      });
}

export function simulationDeviceRoom(room: Room, identity: string): Room {
  const prepare = (command: Parameters<Room['live']['send']>[0]) =>
    simulationDeviceCommand(room.state.read(), identity, identity, command);
  return {
    state: room.state,
    status: room.status,
    roster: room.roster,
    persistence: room.persistence,
    live: { ...room.live, send: (command) => room.live.send(prepare(command)) },
    command: (command) => room.command(prepare(command)),
  };
}

export function simulationDevicePayload(
  command: Parameters<Room['live']['send']>[0]
) {
  return SpaceDeviceCommand.is(command) ? command.payload.command : command;
}
