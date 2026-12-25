import type { Message } from '@platform/message-shared/message';
import type { RoomClient } from '@platform/room-client/room-client';
import type { RoomServer } from '@platform/room-server/room-server';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';

export type ScheduledCommandSink = {
  injectCommand(args: {
    readonly id: string;
    readonly payload: Message;
    readonly identity: string;
  }): Promise<void>;
};

export type ScheduledDispatchSink = {
  command(payload: Message): unknown;
};

export function scheduledCommandSink<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(server: RoomServer<S, C, E, string>): ScheduledCommandSink {
  return server;
}

export function scheduledDispatchSink<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(room: RoomClient<S, C, E, string>): ScheduledDispatchSink {
  return room;
}
