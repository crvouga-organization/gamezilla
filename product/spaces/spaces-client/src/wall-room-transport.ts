import { deferredModule } from '@platform/async-client/deferred-component';
import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';
import type { CreateRoomTransport } from '@product/app-env-client/client-env';
import type { RoomTicketPost } from '@product/spaces-shared/space-room-url';

const SPACE_ROOM_URL = deferredModule(
  () => import('@product/spaces-shared/space-room-url')
);
const WEBSOCKET_ROOM_TRANSPORT = deferredModule(
  () => import('@platform/room-adapter-web-shared/websocket-transport')
);
const ROOM_TRANSPORT_MEASURES = deferredModule(
  () => import('./room-transport-measures')
);
const ROOM_CONNECT_TIMEOUT_MS = 10_000;

type RoomTransportArgs = Parameters<CreateRoomTransport>[0];

function attachTransportListeners(args: {
  readonly created: ClientTransport;
  readonly messageListeners: Set<(raw: unknown) => void>;
  readonly handlerListeners: Set<ClientTransportHandlers>;
  readonly cleanups: (() => void)[];
}): void {
  for (const listener of args.messageListeners) {
    args.cleanups.push(args.created.subscribe(listener));
  }
  for (const handler of args.handlerListeners) {
    args.cleanups.push(args.created.onHandlers(handler));
  }
}

async function buildRealTransport(
  args: RoomTransportArgs,
  post: RoomTicketPost
): Promise<ClientTransport> {
  const [roomUrl, wsTransport, measures] = await Promise.all([
    SPACE_ROOM_URL.load(),
    WEBSOCKET_ROOM_TRANSPORT.load(),
    ROOM_TRANSPORT_MEASURES.load(),
  ]);
  return new wsTransport.WebSocketRoomTransport({
    clock: args.clock,
    timers: args.timers,
    random: args.random,
    connectTimeoutMs: ROOM_CONNECT_TIMEOUT_MS,
    onRoundTrip: measures.roomRoundTrip,
    url: async () => {
      const admission = await roomUrl.requestRoomAdmission(post, {
        apiUrl: args.apiUrl,
        topic: args.topic,
        installId: args.installId,
        sessionToken: await args.getSessionToken(),
      });
      return roomUrl.apiUrlToRoomWebSocketUrl({
        ...args,
        roomTicket: admission.ticket,
        matchGrant: admission.matchGrant,
      });
    },
  });
}

type LazyTransportState = {
  inner: ClientTransport | null;
  pending: Promise<ClientTransport> | null;
  readonly isDestroyed: () => boolean;
  readonly messageListeners: Set<(raw: unknown) => void>;
  readonly handlerListeners: Set<ClientTransportHandlers>;
  readonly cleanups: (() => void)[];
};

function createLazyTransportState(
  isDestroyed: () => boolean
): LazyTransportState {
  let inner: ClientTransport | null = null;
  let pending: Promise<ClientTransport> | null = null;
  const messageListeners = new Set<(raw: unknown) => void>();
  const handlerListeners = new Set<ClientTransportHandlers>();
  const cleanups: (() => void)[] = [];
  return {
    get inner() {
      return inner;
    },
    set inner(next) {
      inner = next;
    },
    get pending() {
      return pending;
    },
    set pending(next) {
      pending = next;
    },
    isDestroyed,
    messageListeners,
    handlerListeners,
    cleanups,
  };
}

function createLazyTransportLoader(
  args: RoomTransportArgs,
  post: RoomTicketPost,
  state: LazyTransportState
): () => Promise<ClientTransport> {
  return () => {
    if (state.inner !== null) return Promise.resolve(state.inner);
    state.pending ??= buildRealTransport(args, post)
      .then((created) => {
        state.inner = created;
        if (state.isDestroyed()) {
          created.destroy();
          return created;
        }
        attachTransportListeners({
          created,
          messageListeners: state.messageListeners,
          handlerListeners: state.handlerListeners,
          cleanups: state.cleanups,
        });
        return created;
      })
      .catch((error: unknown) => {
        state.pending = null;
        throw error;
      });
    return state.pending;
  };
}

function createLazyRoomTransport(
  args: RoomTransportArgs,
  post: RoomTicketPost
): ClientTransport {
  let destroyed = false;
  const state = createLazyTransportState(() => destroyed);
  const ensureTransport = createLazyTransportLoader(args, post, state);

  const connect = async (): Promise<void> => {
    if (destroyed) return;
    const transport = await ensureTransport();
    if (!destroyed) return transport.connect();
  };

  return {
    get isConnected() {
      return state.inner?.isConnected ?? false;
    },
    connect,
    sendJson: (payload) => state.inner?.sendJson(payload),
    subscribe: (handler) => {
      if (state.inner !== null) return state.inner.subscribe(handler);
      state.messageListeners.add(handler);
      return () => {
        state.messageListeners.delete(handler);
      };
    },
    onHandlers: (handlers) => {
      if (state.inner !== null) return state.inner.onHandlers(handlers);
      state.handlerListeners.add(handlers);
      return () => {
        state.handlerListeners.delete(handlers);
      };
    },
    destroy: () => {
      destroyed = true;
      for (const stop of state.cleanups.splice(0)) stop();
      state.messageListeners.clear();
      state.handlerListeners.clear();
      state.inner?.destroy();
    },
    probeLiveness: () => {
      if (state.inner !== null) state.inner.probeLiveness?.();
      else void connect().catch(() => undefined);
    },
    reconnect: () => {
      if (state.inner !== null) state.inner.reconnect?.();
      else void connect().catch(() => undefined);
    },
  };
}

export function wallSpaceRoomTransport(
  post: RoomTicketPost
): CreateRoomTransport {
  return (args) => createLazyRoomTransport(args, post);
}
