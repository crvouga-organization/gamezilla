import type { Clock } from '@platform/clock-shared/types';
import { isPlainRecord } from '@platform/message-shared/message';
import type { ClientTransport } from '@platform/room-shared/transport';
import { ROOM_WIRE_KIND } from '@platform/room-shared/wire';

const FIRST_WAIT_MS = 10_000;
const LONGEST_WAIT_MS = 60_000;
const REOPENINGS = 7;

export type DeviceConnections = {
  readonly watched: (
    device: string,
    transport: ClientTransport,
    openAfresh: () => void
  ) => ClientTransport;
  readonly unansweredMs: (device: string) => number;
  readonly patienceMs: (device: string) => number;
};

function isAnswer(frame: unknown): boolean {
  return isPlainRecord(frame) && frame['kind'] !== ROOM_WIRE_KIND.pong;
}

function isWelcome(frame: unknown): boolean {
  return isPlainRecord(frame) && frame['kind'] === ROOM_WIRE_KIND.welcome;
}

function patienceAfter(reopenings: number): number {
  if (reopenings >= REOPENINGS) return Number.POSITIVE_INFINITY;
  if (reopenings === 0) return FIRST_WAIT_MS;
  return Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** (reopenings - 1));
}

export function createDeviceConnections(clock: Clock): DeviceConnections {
  const answeredAt = new Map<string, number>();
  const reopened = new Map<string, number>();
  return {
    watched: (device, transport, openAfresh) => {
      let isReopening = false;
      reopened.set(device, 0);
      const answered = (): void => {
        answeredAt.set(device, clock.now());
      };
      transport.onHandlers({
        onOpen: () => {
          answered();
          if (isReopening)
            reopened.set(device, (reopened.get(device) ?? 0) + 1);
          isReopening = false;
        },
        onClose: () => {
          if (!isReopening) reopened.set(device, 0);
        },
      });
      transport.subscribe((frame) => {
        if (isAnswer(frame)) answered();
        if (isWelcome(frame)) reopened.set(device, 0);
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
        reconnect: () => {
          isReopening = true;
          openAfresh();
        },
      };
    },
    unansweredMs: (device) =>
      clock.now() - (answeredAt.get(device) ?? clock.now()),
    patienceMs: (device) => patienceAfter(reopened.get(device) ?? 0),
  };
}
