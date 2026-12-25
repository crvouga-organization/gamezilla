import type { Clock } from '@pkgs/clock-shared-ts/types';
import { isPlainRecord } from '@pkgs/message-shared-ts/message';
import type { ClientTransport } from '@pkgs/room-root-shared-ts/transport';
import { ROOM_WIRE_KIND } from '@pkgs/room-root-shared-ts/wire';

export type DeviceConnections = {
  readonly watched: (
    device: string,
    transport: ClientTransport,
    openAfresh: () => void
  ) => ClientTransport;
  readonly unansweredMs: (device: string) => number;
};

function isAnswer(frame: unknown): boolean {
  return isPlainRecord(frame) && frame['kind'] !== ROOM_WIRE_KIND.pong;
}

export function createDeviceConnections(clock: Clock): DeviceConnections {
  const answeredAt = new Map<string, number>();
  return {
    watched: (device, transport, openAfresh) => {
      const answered = (): void => {
        answeredAt.set(device, clock.now());
      };
      transport.onHandlers({ onOpen: answered });
      transport.subscribe((frame) => {
        if (isAnswer(frame)) answered();
      });
      return {
        get isConnected() {
          return transport.isConnected;
        },
        connect: () => transport.connect(),
        sendJson: (payload) => transport.sendJson(payload),
        subscribe: (handler) => transport.subscribe(handler),
        onHandlers: (handlers) => transport.onHandlers(handlers),
        destroy: () => transport.destroy(),
        reconnect: openAfresh,
      };
    },
    unansweredMs: (device) =>
      clock.now() - (answeredAt.get(device) ?? clock.now()),
  };
}
