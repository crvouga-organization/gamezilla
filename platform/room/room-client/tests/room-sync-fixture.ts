import { asKeyword } from '@platform/keyword-shared/keyword';
import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';
import {
  assertRoomModuleName,
  type RoomCommandPayload,
  type RoomEvent,
  type RoomModule,
  type RoomState,
} from '@platform/room-shared/types';

export const TICK_EVENT = { type: asKeyword('test/tick'), payload: null };

export function stubModule(): RoomModule<
  RoomState,
  RoomCommandPayload,
  RoomEvent,
  string
> {
  return {
    name: assertRoomModuleName('space'),
    initial: () => ({}),
    decide: () => ({ ok: true, events: [] }),
    reduce: (state) => state,
    hash: () => 'stub',
    effects: { recover: () => [], handlers: [] },
    connections: {},
  };
}

export function createTransportDouble() {
  const readers = new Set<(frame: unknown) => void>();
  const handlers = new Set<ClientTransportHandlers>();
  const sent: unknown[] = [];
  let connected = false;
  let reconnects = 0;

  const open = (): void => {
    connected = true;
    for (const h of handlers) h.onOpen?.();
  };

  const close = (): void => {
    connected = false;
    for (const h of handlers) h.onClose?.();
  };

  const transport: ClientTransport = {
    get isConnected() {
      return connected;
    },
    connect: () => {
      open();
    },
    sendJson: (payload) => {
      sent.push(payload);
    },
    subscribe: (reader) => {
      readers.add(reader);
      return () => readers.delete(reader);
    },
    onHandlers: (h) => {
      handlers.add(h);
      return () => handlers.delete(h);
    },
    reconnect: () => {
      reconnects += 1;
      close();
      open();
    },
    destroy: () => {
      connected = false;
      readers.clear();
      handlers.clear();
    },
  };

  return {
    transport,
    sent,
    reconnects: () => reconnects,
    dropAndReturn: () => {
      close();
      open();
    },
    deliver: (frame: unknown) => {
      for (const read of readers) read(frame);
    },
  };
}

export const countKey = asKeyword('test/count');

export function countingModule(): ReturnType<typeof stubModule> {
  return {
    ...stubModule(),
    decide: () => ({ ok: true, events: [TICK_EVENT] }),
    reduce: (state) => ({
      ...state,
      [countKey]: Number(state[countKey] ?? 0) + 1,
    }),
  };
}
