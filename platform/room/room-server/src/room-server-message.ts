import {
  PONG_FRAME,
  type RoomConnection,
} from '@platform/room-shared/room-server-types';
import {
  type ClientToServerWire,
  parseClientToServerWire,
  ROOM_WIRE_KIND,
} from '@platform/room-shared/wire';

export function routeRoomMessage(
  connection: RoomConnection,
  raw: unknown,
  handlers: {
    readonly sync: (
      frame: Extract<ClientToServerWire, { kind: 'sync' }>
    ) => Promise<void>;
    readonly signal: (
      frame: Extract<ClientToServerWire, { kind: 'signal' }>
    ) => Promise<void>;
    readonly command: (
      frame: Extract<ClientToServerWire, { kind: 'command' }>
    ) => Promise<void>;
    readonly commands: (
      frame: Extract<ClientToServerWire, { kind: 'commands' }>
    ) => Promise<void>;
  }
): Promise<void> {
  const parsed = parseClientToServerWire(raw);
  if (parsed === null) return Promise.resolve();
  switch (parsed.kind) {
    case ROOM_WIRE_KIND.ping:
      connection.send(PONG_FRAME);
      return Promise.resolve();
    case ROOM_WIRE_KIND.sync:
      return handlers.sync(parsed);
    case ROOM_WIRE_KIND.signal:
      return handlers.signal(parsed);
    case ROOM_WIRE_KIND.commands:
      return handlers.commands(parsed);
    default:
      return handlers.command(parsed);
  }
}
