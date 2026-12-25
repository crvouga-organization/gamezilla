import type { ClientTransport } from '@platform/room-shared/transport';
import type { ServerToClientWire } from '@platform/room-shared/wire';

export function queueTransport() {
  let receive = (_raw: unknown): void => {};
  const sent: unknown[] = [];
  const transport: ClientTransport = {
    isConnected: true,
    connect: () => {},
    sendJson: (raw) => {
      sent.push(raw);
    },
    subscribe: (handler) => {
      receive = handler;
      return () => {
        receive = () => {};
      };
    },
    onHandlers: () => () => {},
    destroy: () => {},
  };
  return {
    transport,
    sent,
    deliver: (raw: ServerToClientWire) => receive(raw),
    welcome: () =>
      receive({ v: 1, kind: 'welcome', fromSeq: 2, lastSeq: 2, entries: [] }),
    acknowledge: (commandId: string) =>
      receive({ v: 1, kind: 'committed', commandId, entries: [] }),
  };
}
