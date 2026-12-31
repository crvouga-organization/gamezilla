import {
  createInMemoryNetworkStatePort,
  type NetworkStatePort,
  networkStateNone,
  networkStateWifi,
} from '@platform/device-shared/network-state';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type { HubSocketData } from '@platform/pubsub-websocket-server/hub-host';
import type {
  OpenSocket,
  SocketHandlers,
} from '@platform/pubsub-websocket-shared/socket';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { never } from './life';
import { type LiveHub, UPGRADE_HEADER } from './live-hub';

const SHORTEST_TRIP_MS = 4;
const LONGEST_TRIP_MS = 90;
const SWITCHING_PROTOCOLS = 101;

export type Answer = { readonly status: number; readonly text: string };

type FarSide = {
  readonly ask: (request: Request) => Promise<Answer>;
  readonly answered: (isLost: boolean) => void;
  readonly hub: LiveHub;
};

type Send = (raw: string) => void;

type Socket = {
  readonly handlers: SocketHandlers;
  isOpen: boolean;
  data: HubSocketData | null;
};

type Line = {
  isUp: boolean;
  hasEnded: boolean;
  outages: number;
  inFlight: number;
  losesNextAnswer: boolean;
  up: PromiseWithResolvers<void>;
};

export type DeviceLink = {
  readonly network: NetworkStatePort;
  readonly send: (request: Request) => Promise<Answer>;
  readonly download: () => Promise<void>;
  readonly openSocket: OpenSocket;
  readonly isUp: () => boolean;
  readonly isLive: () => boolean;
  readonly isBusy: () => boolean;
  readonly loseNextAnswer: () => void;
  readonly goDown: () => void;
  readonly comeUp: () => void;
  readonly breakSockets: () => void;
  readonly end: () => void;
};

export const CONNECTION_GONE = 'the connection is gone';

const noConnection = (): HttpNetworkError =>
  new HttpNetworkError(CONNECTION_GONE);

const noDownload = (): TypeError =>
  new TypeError('Failed to fetch dynamically imported module: live messages');

function openLine(): Line {
  const up = Promise.withResolvers<void>();
  up.resolve();
  return {
    isUp: true,
    hasEnded: false,
    outages: 0,
    inFlight: 0,
    losesNextAnswer: false,
    up,
  };
}

function checksOf(line: Line, refusal: () => Error): () => Promise<void> {
  const { outages } = line;
  return async () => {
    if (line.hasEnded) await never();
    if (!line.isUp || line.outages !== outages) throw refusal();
  };
}

function downloadsOver(line: Line, travels: Travels): DeviceLink['download'] {
  return async () => {
    const checked = checksOf(line, noDownload);
    await checked();
    await travels();
    await checked();
  };
}

function requestsOver(
  line: Line,
  travels: Travels,
  { ask, answered }: Pick<FarSide, 'ask' | 'answered'>
): DeviceLink['send'] {
  const sendOnce = async (request: Request): Promise<Answer> => {
    const checked = checksOf(line, noConnection);
    await checked();
    await travels();
    await checked();
    const answer = await ask(request);
    await travels();
    await checked();
    const isLost = line.losesNextAnswer;
    line.losesNextAnswer = false;
    answered(isLost);
    if (isLost) throw noConnection();
    return answer;
  };
  return async (request) => {
    line.inFlight += 1;
    try {
      return await sendOnce(request);
    } finally {
      line.inFlight -= 1;
    }
  };
}

function lane(
  line: Line,
  socket: Socket,
  travels: Travels,
  deliver: Send
): Send {
  let earlier = Promise.resolve();
  return (raw) => {
    const arrives = travels();
    earlier = earlier.then(async () => {
      await arrives;
      await line.up.promise;
      if (socket.isOpen) deliver(raw);
    });
  };
}

type Travels = () => Promise<void>;

function tripsOf({ ports }: Session): Travels {
  const { timers, random } = ports;
  return () =>
    new Promise((resolve) => {
      const share = random();
      timers.setTimeout(
        resolve,
        Math.round(SHORTEST_TRIP_MS + share * LONGEST_TRIP_MS)
      );
    });
}

type SocketLine = {
  readonly line: Line;
  readonly travels: Travels;
  readonly send: DeviceLink['send'];
  readonly hub: LiveHub;
  readonly createId: () => string;
};

type Sockets = Pick<DeviceLink, 'openSocket' | 'isLive'> & {
  readonly breakAll: () => void;
  readonly closeAll: () => void;
};

function closing(open: Set<Socket>, { travels, hub }: SocketLine) {
  const close = (socket: Socket): void => {
    if (!socket.isOpen) return;
    socket.isOpen = false;
    open.delete(socket);
    const { data } = socket;
    if (data !== null) void travels().then(() => hub.close(data));
  };
  const breakUp = (socket: Socket): void => {
    if (!socket.isOpen) return;
    close(socket);
    socket.handlers.onClose();
  };
  return { close, breakUp };
}

async function connect(
  socket: Socket,
  { send, hub, createId }: SocketLine,
  {
    url,
    toApp,
    breakUp,
  }: {
    readonly url: string;
    readonly toApp: Send;
    readonly breakUp: () => void;
  }
): Promise<void> {
  const ticket = createId();
  const headers = { upgrade: 'websocket', [UPGRADE_HEADER]: ticket };
  const request = new Request(url.replace(/^ws/, 'http'), { headers });
  const answer = await send(request).catch(() => null);
  const data = hub.takeUpgrade(ticket) ?? null;
  if (!socket.isOpen) return;
  if (answer?.status !== SWITCHING_PROTOCOLS || data === null) {
    breakUp();
    return;
  }
  socket.data = data;
  socket.handlers.onOpen();
  await hub.open(data, { send: toApp, close: breakUp });
}

function socketsOver(over: SocketLine): Sockets {
  const { line, travels, hub } = over;
  const open = new Set<Socket>();
  const { close, breakUp } = closing(open, over);
  return {
    openSocket: (url, handlers) => {
      const socket: Socket = { handlers, isOpen: true, data: null };
      open.add(socket);
      const toApp = lane(line, socket, travels, handlers.onMessage);
      const listener = { send: toApp, close: () => breakUp(socket) };
      const toHub = lane(line, socket, travels, (raw) => {
        if (socket.data !== null) void hub.message(socket.data, raw, listener);
      });
      void connect(socket, over, { url, toApp, breakUp: listener.close });
      return { send: toHub, close: () => close(socket) };
    },
    isLive: () => [...open].some(({ data }) => data !== null),
    breakAll: () => {
      for (const socket of [...open]) breakUp(socket);
    },
    closeAll: () => {
      for (const socket of [...open]) close(socket);
    },
  };
}

export function linkDevice(
  session: Session,
  { ask, answered, hub }: FarSide
): DeviceLink {
  const { createId } = session.ports;
  const network = createInMemoryNetworkStatePort();
  const line = openLine();
  const travels = tripsOf(session);
  const send = requestsOver(line, travels, { ask, answered });
  const { openSocket, isLive, breakAll, closeAll } = socketsOver({
    line,
    travels,
    send,
    hub,
    createId,
  });
  return {
    network,
    send,
    download: downloadsOver(line, travels),
    openSocket,
    isUp: () => line.isUp,
    isLive,
    isBusy: () => line.inFlight > 0,
    loseNextAnswer: () => {
      line.losesNextAnswer = true;
    },
    goDown: () => {
      if (!line.isUp) return;
      line.isUp = false;
      line.outages += 1;
      line.up = Promise.withResolvers();
      network.emit(networkStateNone());
    },
    comeUp: () => {
      if (line.isUp) return;
      line.isUp = true;
      line.up.resolve();
      network.emit(networkStateWifi());
    },
    breakSockets: breakAll,
    end: () => {
      line.hasEnded = true;
      closeAll();
    },
  };
}
