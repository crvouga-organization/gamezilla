import type { SocketHandlers } from '@platform/pubsub-websocket-shared/socket';
import type { Schedule } from '@platform/storage-scenarios-harness/postgres-cluster';

type Pipe = {
  readonly send: (arrive: () => void) => void;
  readonly drop: () => void;
  readonly hold: () => void;
  readonly release: () => void;
  readonly isWaiting: () => boolean;
};

export type SimulatedSocket = {
  readonly up: Pipe;
  readonly down: Pipe;
  readonly server: WebSocket;
  readonly tags: string[];
  readonly open: () => void;
  readonly end: () => void;
  isOpen: boolean;
  isKnownToHub: boolean;
  isSilent: boolean;
};

function createPipe(schedule: Schedule): Pipe {
  const waiting: (() => void)[] = [];
  const state = { isHeld: false };
  const next = (): void => {
    if (!state.isHeld) waiting.shift()?.();
  };
  return {
    send: (arrive) => {
      waiting.push(arrive);
      schedule(next);
    },
    drop: () => {
      waiting.length = 0;
    },
    hold: () => {
      state.isHeld = true;
    },
    release: () => {
      state.isHeld = false;
      for (const _ of waiting) schedule(next);
    },
    isWaiting: () => waiting.length > 0,
  };
}

function serverSide(send: (raw: string) => void, close: () => void): WebSocket {
  const kept: { attachment: unknown } = { attachment: null };
  const socket = Object.create(null);
  return Object.assign(socket, {
    send,
    close,
    serializeAttachment: (value: unknown) => {
      kept.attachment = structuredClone(value);
    },
    deserializeAttachment: () => structuredClone(kept.attachment),
  });
}

export function createSimulatedSocket(
  schedule: Schedule,
  handlers: SocketHandlers,
  forget: (socket: SimulatedSocket) => void
): SimulatedSocket {
  const down = createPipe(schedule);
  const socket: SimulatedSocket = {
    up: createPipe(schedule),
    down,
    server: serverSide(
      (raw) =>
        down.send(() => {
          if (socket.isOpen) handlers.onMessage(raw);
        }),
      () => {
        forget(socket);
        down.send(socket.end);
      }
    ),
    tags: [],
    open: () => {
      if (socket.isOpen) handlers.onOpen();
    },
    end: () => {
      if (!socket.isOpen) return;
      socket.isOpen = false;
      handlers.onClose();
    },
    isOpen: true,
    isKnownToHub: false,
    isSilent: false,
  };
  return socket;
}

export function stop({ up, down }: SimulatedSocket): void {
  up.hold();
  down.hold();
}

export function letGo({ up, down, isSilent }: SimulatedSocket): void {
  if (isSilent) return;
  up.release();
  down.release();
}

export function breakOff({ up, down, end }: SimulatedSocket): void {
  up.drop();
  down.drop();
  down.send(end);
}
